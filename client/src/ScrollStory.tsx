// ScrollStory — the lightweight, scroll-driven animation layer added
// 2026-12-15 at the owner's request, modelled on the reference reel he
// sent (a logistics site where one container travels through the whole
// page: crane lifts it off the stack, it lands on a truck, the truck
// drives into a dark services scene, two panels open like doors, and
// headings reveal letter by letter over giant faded background words).
//
// Deliberately NOT a second 3D scene: the real 360° truck at the top of
// the page (Truck3D.tsx) is untouched and stays the only heavy piece.
// Everything here is one inline SVG plus CSS transforms/opacity driven
// by scroll progress read in a rAF loop that only runs while the
// journey is on screen — cheap on
// phones, no extra downloads, no libraries.
//
// prefers-reduced-motion gets a static version: no tall sticky scroll
// track, no scramble, no parallax — the container simply sits on the
// truck with all the words readable at once. Headings elsewhere also
// render plain for reduced-motion visitors, and every heading's real
// text is present in the DOM before any animation runs (the reveal is
// an entrance animation added when the heading approaches the
// viewport), so nothing is ever hidden waiting on JavaScript.

import { useEffect, useRef, useState } from "react";

/* ------------------------------ small helpers ------------------------------ */

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

/** Smooth 0→1 ramp of progress `p` between `a` and `b`. */
function seg(p: number, a: number, b: number): number {
  const t = clamp01((p - a) / (b - a));
  return t * t * (3 - 2 * t);
}

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

function mixHex(c1: string, c2: string, t: number): string {
  const n = (c: string, i: number) => parseInt(c.slice(i, i + 2), 16);
  const r = Math.round(lerp(n(c1, 1), n(c2, 1), t));
  const g = Math.round(lerp(n(c1, 3), n(c2, 3), t));
  const b = Math.round(lerp(n(c1, 5), n(c2, 5), t));
  return `rgb(${r},${g},${b})`;
}

/** Opacity for a caption that fades in at `start` and out at `end`. */
function windowOpacity(p: number, start: number, end: number): number {
  return seg(p, start, start + 0.05) * (1 - seg(p, end - 0.05, end));
}

export function usePrefersReducedMotion(): boolean {
  const [reduced, setReduced] = useState<boolean>(
    () =>
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches,
  );
  useEffect(() => {
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    const onChange = () => setReduced(mq.matches);
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);
  return reduced;
}

/** True once the referenced element approaches the viewport (once only). */
function useInView<T extends HTMLElement>() {
  const ref = useRef<T | null>(null);
  const [inView, setInView] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (typeof IntersectionObserver === "undefined") {
      setInView(true);
      return;
    }
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setInView(true);
          io.disconnect();
        }
      },
      // Start a little before the heading scrolls into sight so the
      // reveal is already playing as it enters, never after.
      { rootMargin: "0px 0px 80px 0px", threshold: 0.1 },
    );
    io.observe(el);
    return () => io.disconnect();
  }, []);
  return { ref, inView };
}

/* --------------------------- heading text reveal --------------------------- */

export type HeadingSegment = { text: string; className?: string };

const SCRAMBLE_CHARS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789#/";

/**
 * Staggered word-rise reveal for section headings, with an optional
 * scramble (letters cycle, then settle left-to-right into the real
 * text) for the biggest headings — the reel's text treatment.
 * The exact heading text is always in the DOM (sr-only copy for
 * assistive tech, visual copy aria-hidden), and before the reveal
 * triggers the visual copy is simply the plain heading, so a
 * no-JavaScript or reduced-motion visit loses nothing.
 */
export function AnimatedHeadingText({
  segments,
  scramble = false,
}: {
  segments: HeadingSegment[];
  scramble?: boolean;
}) {
  const reduced = usePrefersReducedMotion();
  const { ref, inView } = useInView<HTMLSpanElement>();
  const fullText = segments.map((s) => s.text).join("");
  const [display, setDisplay] = useState(fullText);

  useEffect(() => {
    if (!scramble || reduced || !inView) return;
    let frame = 0;
    const totalFrames = 26; // ~0.7s at 28ms
    const id = window.setInterval(() => {
      frame += 1;
      const resolved = Math.floor((frame / totalFrames) * fullText.length);
      if (frame >= totalFrames) {
        setDisplay(fullText);
        window.clearInterval(id);
        return;
      }
      setDisplay(
        fullText
          .split("")
          .map((ch, i) => {
            if (i < resolved || !/[A-Za-z0-9]/.test(ch)) return ch;
            const pick =
              SCRAMBLE_CHARS[
                Math.floor(Math.random() * SCRAMBLE_CHARS.length)
              ] ?? "#";
            return ch === ch.toLowerCase() ? pick.toLowerCase() : pick;
          })
          .join(""),
      );
    }, 28);
    return () => window.clearInterval(id);
  }, [scramble, reduced, inView, fullText]);

  if (reduced) {
    return (
      <>
        {segments.map((s, i) => (
          <span key={i} className={s.className}>
            {s.text}
          </span>
        ))}
      </>
    );
  }

  let offset = 0;
  let wordIndex = 0;
  return (
    <>
      <span className="sr-only">{fullText}</span>
      <span ref={ref} aria-hidden="true">
        {segments.map((s, si) => {
          const start = offset;
          offset += s.text.length;
          if (scramble) {
            return (
              <span key={si} className={s.className}>
                {display.slice(start, start + s.text.length)}
              </span>
            );
          }
          return (
            <span key={si} className={s.className}>
              {s.text.split(/(\s+)/).map((part, pi) => {
                if (!part.trim()) return part;
                const delay = wordIndex * 70;
                wordIndex += 1;
                return (
                  <span
                    key={pi}
                    className={`inline-block ${s.className ?? ""} ${inView ? "rx-word-rise" : ""}`}
                    style={{ animationDelay: `${delay}ms` }}
                  >
                    {part}
                  </span>
                );
              })}
            </span>
          );
        })}
      </span>
    </>
  );
}

/* ------------------------- giant background word --------------------------- */

/**
 * The reel's oversized faded typography behind a section. Purely
 * decorative (aria-hidden, pointer-events-none); drifts sideways as
 * the section passes through the viewport via a CSS scroll-driven
 * animation where supported, and simply sits still everywhere else
 * (including reduced-motion — see theme.css).
 */
export function GiantWord({
  word,
  className = "",
}: {
  word: string;
  className?: string;
}) {
  return (
    <span
      aria-hidden="true"
      className={`rx-giant pointer-events-none absolute select-none whitespace-nowrap font-condensed font-bold uppercase leading-none ${className}`}
    >
      {word}
    </span>
  );
}

/**
 * Scroll progress (0..1) through a tall sticky section, read in a rAF
 * loop that only runs while the section is on screen. Scroll events
 * are not used on purpose: they can be coalesced, retargeted to an
 * inner scroller, or simply not delivered by some webviews, and a
 * missed event would freeze an animation mid-story. One rect read per
 * frame, and state only changes when progress actually moved, keeps
 * this cheap on phones.
 */
function useScrollProgress<T extends HTMLElement>(enabled: boolean) {
  const ref = useRef<T | null>(null);
  const [p, setP] = useState(0);

  useEffect(() => {
    if (!enabled) return;
    const section = ref.current;
    if (!section) return;
    let raf = 0;
    let running = false;
    let lastP = -1;

    const tick = () => {
      if (!running) return;
      const rect = section.getBoundingClientRect();
      const travel = rect.height - window.innerHeight;
      if (travel > 0) {
        const next = clamp01(-rect.top / travel);
        if (Math.abs(next - lastP) > 0.0005) {
          lastP = next;
          setP(next);
        }
      }
      raf = window.requestAnimationFrame(tick);
    };
    const start = () => {
      if (running) return;
      running = true;
      raf = window.requestAnimationFrame(tick);
    };
    const stop = () => {
      running = false;
      if (raf) window.cancelAnimationFrame(raf);
      raf = 0;
    };

    if (typeof IntersectionObserver === "undefined") {
      start();
      return stop;
    }
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) start();
        else stop();
      },
      { rootMargin: "120px 0px" },
    );
    io.observe(section);
    return () => {
      io.disconnect();
      stop();
    };
  }, [enabled]);

  return { ref, p };
}

/* ------------------------------ the journey -------------------------------- */

const JOURNEY_SERVICES = [
  "Load Finding",
  "Rate Negotiation",
  "Paperwork Handled",
  "24/7 Dispatcher Support",
];

/** One container box in the stack / on the truck. */
function ContainerBox({
  x,
  y,
  fill,
  stripe,
  label,
  dark = true,
}: {
  x: number;
  y: number;
  fill: string;
  stripe: string;
  label?: string;
  dark?: boolean;
}) {
  return (
    <g>
      <rect x={x} y={y} width={300} height={72} rx={4} fill={fill} stroke={dark ? "rgba(255,255,255,0.55)" : "rgba(10,31,61,0.4)"} strokeWidth={2} />
      <rect x={x} y={y} width={300} height={10} fill={stripe} />
      {Array.from({ length: 9 }, (_, i) => (
        <line
          key={i}
          x1={x + 34 + i * 30}
          y1={y + 14}
          x2={x + 34 + i * 30}
          y2={y + 66}
          stroke={dark ? "rgba(255,255,255,0.22)" : "rgba(10,31,61,0.18)"}
          strokeWidth={5}
        />
      ))}
      {label ? (
        <text
          x={x + 150}
          y={y + 50}
          textAnchor="middle"
          fill="#0a1f3d"
          fontSize={27}
          fontWeight={700}
          fontFamily="'Barlow Condensed', sans-serif"
          letterSpacing={2}
        >
          {label}
        </text>
      ) : null}
    </g>
  );
}

function Wheel({ cx, cy, r, rotate, dark = true }: { cx: number; cy: number; r: number; rotate: number; dark?: boolean }) {
  return (
    <g>
      <circle cx={cx} cy={cy} r={r} fill="#0b1526" stroke={dark ? "rgba(255,255,255,0.7)" : "rgba(10,31,61,0.55)"} strokeWidth={3} />
      <g transform={`rotate(${rotate} ${cx} ${cy})`} stroke={dark ? "rgba(255,255,255,0.65)" : "rgba(255,255,255,0.75)"} strokeWidth={4}>
        <line x1={cx - r + 5} y1={cy} x2={cx + r - 5} y2={cy} />
        <line x1={cx} y1={cy - r + 5} x2={cx} y2={cy + r - 5} />
      </g>
      <circle cx={cx} cy={cy} r={6} fill="#c8102e" />
    </g>
  );
}

/**
 * The 2D scene at journey progress `p` (0 = container on the stack,
 * ~0.46 = landed on the truck, 0.68 = truck driven off to the right).
 * `staticMode` freezes the landed moment with the crane gone, for the
 * reduced-motion version.
 */
function JourneyScene({ p, staticMode = false, dark = true }: { p: number; staticMode?: boolean; dark?: boolean }) {
  const lift = seg(p, 0.04, 0.2);
  const carry = seg(p, 0.2, 0.4);
  const lower = seg(p, 0.36, 0.46);
  const drive = staticMode ? 0 : seg(p, 0.48, 0.68);

  // The travelling container: stack top → lifted → across → onto trailer.
  const cx = lerp(60, 585, carry) + drive * 330;
  const cy = lerp(lerp(268, 138, lift), 326, lower);

  const gantryOpacity = staticMode ? 0 : 1 - seg(p, 0.46, 0.56);
  const stackOpacity = 1 - drive * 0.75;
  const trolleyX = cx + 150;
  const dashOffset = -((p * 900) % 120);
  // Scene linework flips with the theme: pale lines on the navy
  // journey in dark theme, navy lines on the light journey in light
  // theme, so the animation itself is never stuck in the old theme.
  const line = dark ? "rgba(255,255,255,0.75)" : "rgba(10,31,61,0.6)";
  const lineSoft = dark ? "rgba(255,255,255,0.5)" : "rgba(10,31,61,0.42)";

  return (
    <svg
      viewBox="0 0 1200 560"
      className="h-auto w-full"
      role="img"
      aria-label="Animation: a container is lifted from a stack by a crane, placed on a RoadxSolutions truck, and the truck drives away"
    >
      {/* gantry crane */}
      <g opacity={gantryOpacity} stroke={line} strokeWidth={7}>
        <line x1={36} y1={470} x2={36} y2={84} />
        <line x1={990} y1={470} x2={990} y2={84} />
        <line x1={20} y1={84} x2={1010} y2={84} />
        <line x1={36} y1={150} x2={110} y2={84} strokeWidth={4} />
        <line x1={990} y1={150} x2={916} y2={84} strokeWidth={4} />
      </g>
      <g opacity={gantryOpacity}>
        <rect x={trolleyX - 34} y={66} width={68} height={30} rx={4} fill="#c8102e" />
        <line x1={trolleyX - 110} y1={96} x2={cx + 26} y2={cy} stroke={line} strokeWidth={3} />
        <line x1={trolleyX + 110} y1={96} x2={cx + 274} y2={cy} stroke={line} strokeWidth={3} />
        <rect x={cx + 8} y={cy - 12} width={284} height={12} fill="#c8102e" />
      </g>

      {/* container stack (left) */}
      <g opacity={stackOpacity} transform={`translate(${-drive * 110} 0)`}>
        <ContainerBox x={60} y={398} fill={dark ? "#12294d" : "#b9cadd"} stripe="#c8102e" dark={dark} />
        <ContainerBox x={60} y={322} fill={dark ? "#1b3a68" : "#8fa8c4"} stripe={dark ? "rgba(255,255,255,0.35)" : "rgba(10,31,61,0.35)"} dark={dark} />
        <ContainerBox x={392} y={398} fill={dark ? "#0e2242" : "#cdd9e8"} stripe={dark ? "rgba(255,255,255,0.3)" : "rgba(10,31,61,0.3)"} dark={dark} />
      </g>

      {/* speed lines while driving */}
      <g opacity={drive * (1 - drive) * 2.4} stroke={lineSoft} strokeWidth={5} strokeLinecap="round">
        <line x1={180} y1={330} x2={330} y2={330} />
        <line x1={120} y1={372} x2={320} y2={372} />
        <line x1={200} y1={414} x2={340} y2={414} />
      </g>

      {/* truck: trailer chassis + cab, container lands on the trailer */}
      <g transform={`translate(${drive * 330} 0)`}>
        <rect x={560} y={398} width={380} height={16} fill={dark ? "#e8eef6" : "#aebfd6"} />
        <rect x={560} y={414} width={380} height={8} fill="#c8102e" />
        {/* cab */}
        <path
          d="M940 470 L940 330 Q940 316 954 316 L1006 316 L1058 372 Q1066 380 1078 382 L1108 388 Q1122 391 1122 406 L1122 470 Z"
          fill={dark ? "#f4f7fb" : "#ffffff"}
          stroke="rgba(10,31,61,0.35)"
          strokeWidth={2}
        />
        <path d="M956 332 L1000 332 L1042 376 L956 376 Z" fill="#0a1f3d" />
        <rect x={940} y={398} width={182} height={14} fill="#c8102e" />
        <rect x={1096} y={414} width={26} height={16} rx={3} fill="#ffd34d" />
        <Wheel cx={648} cy={446} r={27} rotate={drive * 560} dark={dark} />
        <Wheel cx={716} cy={446} r={27} rotate={drive * 560} dark={dark} />
        <Wheel cx={1016} cy={446} r={29} rotate={drive * 560} dark={dark} />
      </g>

      {/* the travelling container (drawn last, above crane cables' load) */}
      <ContainerBox x={cx} y={cy} fill="#ffffff" stripe="#c8102e" label="RoadxSolutions" dark={dark} />

      {/* road */}
      <line x1={0} y1={474} x2={1200} y2={474} stroke={lineSoft} strokeWidth={3} />
      <g stroke="#c8102e" strokeWidth={6} strokeLinecap="round">
        {Array.from({ length: 12 }, (_, i) => (
          <line key={i} x1={i * 120 + dashOffset} y1={498} x2={i * 120 + dashOffset + 62} y2={498} />
        ))}
      </g>
    </svg>
  );
}

/** Phase caption with a short scramble as each new phase arrives. */
function PhaseCaption({ text }: { text: string }) {
  const [display, setDisplay] = useState(text);
  useEffect(() => {
    let frame = 0;
    const totalFrames = 16;
    const id = window.setInterval(() => {
      frame += 1;
      const resolved = Math.floor((frame / totalFrames) * text.length);
      if (frame >= totalFrames) {
        setDisplay(text);
        window.clearInterval(id);
        return;
      }
      setDisplay(
        text
          .split("")
          .map((ch, i) =>
            i < resolved || ch === " "
              ? ch
              : (SCRAMBLE_CHARS[Math.floor(Math.random() * SCRAMBLE_CHARS.length)] ?? "#"),
          )
          .join(""),
      );
    }, 30);
    return () => window.clearInterval(id);
  }, [text]);
  return <>{display}</>;
}

const PHASES = [
  { until: 0.34, caption: "FROM THE STACK", note: "Your freight, picked up and handled with care." },
  { until: 0.62, caption: "ONTO YOUR TRUCK", note: "Loaded, secured and ready to roll." },
  { until: 0.86, caption: "ON THE ROAD", note: "We find the loads. You keep the wheels turning." },
  { until: 1.01, caption: "WE DISPATCH. YOU DRIVE.", note: "" },
];
const JOURNEY_STEPS = ["Stack", "Truck", "Road", "Services"];

/**
 * The scroll journey between the hero and the Services section:
 * container stack → crane lift → onto the truck → truck drives into
 * the dark, service words stagger in → two trailer-door panels close
 * and open again onto a light panel that hands over to Services.
 * Background colour travels navy → near-black navy → white with it.
 */
export function ScrollJourney({ onSkip, dark = false }: { onSkip: () => void; dark?: boolean }) {
  const reduced = usePrefersReducedMotion();
  const { ref: sectionRef, p } = useScrollProgress<HTMLElement>(!reduced);

  if (reduced) {
    // Static fallback: same story in one still frame, all words
    // readable, no sticky scroll track to travel through.
    return (
      <section aria-label="From the stack to the road" className="relative overflow-hidden bg-[var(--rx-inverse-bg)] py-14 sm:py-20">
        <GiantWord word="Dispatch" className="right-0 top-2 text-[24vw] text-[var(--color-paper)]/[0.05] lg:text-[15rem]" />
        <div className="relative mx-auto max-w-6xl px-4">
          <p className="font-condensed text-sm font-bold uppercase tracking-[0.3em] text-[var(--rx-inverse-muted)]">
            From the stack to the road
          </p>
          <h2 className="mt-3 font-condensed text-4xl font-bold uppercase leading-none text-[var(--rx-inverse-ink)] sm:text-6xl">
            We Dispatch. <span className="text-[#c8102e]">You Drive.</span>
          </h2>
          <div className="mt-8">
            <JourneyScene p={0.46} staticMode dark={dark} />
          </div>
          <ul className="mt-6 flex flex-wrap gap-x-8 gap-y-2 font-condensed text-xl font-bold uppercase tracking-wide text-[var(--rx-inverse-ink)]">
            {JOURNEY_SERVICES.map((s) => (
              <li key={s} className="flex items-center gap-2">
                <span className="h-2 w-2 bg-[#c8102e]" aria-hidden="true" /> {s}
              </li>
            ))}
          </ul>
        </div>
      </section>
    );
  }

  const light = seg(p, 0.68, 0.88);
  // The whole journey lives inside the active theme (owner,
  // 2026-12-19): in light theme it travels pale blue-grey to white
  // with navy text; in dark theme deep navy to near-black navy with
  // white text, settling onto the page surface either way.
  const surface = dark ? "#071630" : "#ffffff";
  const onSurface = dark ? "#ffffff" : "#0a1f3d";
  const journeyStart = dark ? "#0a1f3d" : "#eef3f9";
  const journeyMid = dark ? "#050f22" : "#d9e4f0";
  const bg =
    p < 0.5
      ? mixHex(journeyStart, journeyMid, seg(p, 0.1, 0.5))
      : mixHex(journeyMid, surface, light);
  const phase = PHASES.find((ph) => p < ph.until) ?? PHASES[PHASES.length - 1]!;
  const doorsClose = seg(p, 0.7, 0.84);
  const doorsOpen = seg(p, 0.885, 1);
  const doorShift = (1 - doorsClose + doorsOpen) * 102;
  const finalOpacity = seg(p, 0.83, 0.89);

  return (
    <section
      ref={sectionRef}
      aria-label="Scroll animation: a container travels from the stack onto a RoadxSolutions truck"
      className="relative h-[300svh] sm:h-[330svh]"
    >
      <div
        className="rx-journey-stage sticky top-16 flex h-[calc(100svh-4rem)] flex-col overflow-hidden"
        style={{ backgroundColor: bg }}
      >
        {/* giant faded word, crossfading as the section lightens */}
        <span
          aria-hidden="true"
          className="pointer-events-none absolute left-0 top-[6%] select-none whitespace-nowrap font-condensed text-[26vw] font-bold uppercase leading-none lg:text-[17rem]"
          style={{
            color: onSurface,
            opacity: (1 - light) * 0.07,
            transform: `translateX(${-p * 12}%)`,
          }}
        >
          Dispatch
        </span>
        <span
          aria-hidden="true"
          className="pointer-events-none absolute left-0 top-[6%] select-none whitespace-nowrap font-condensed text-[26vw] font-bold uppercase leading-none text-[var(--color-paper)]/[0.06] lg:text-[17rem]"
          style={{
            opacity: light * 0.07,
            transform: `translateX(${-p * 12}%)`,
          }}
        >
          Dispatch
        </span>

        <div className="relative mx-auto flex w-full max-w-6xl flex-1 flex-col justify-between px-4 pb-20 pt-8 sm:pt-10">
          <div>
          <p
            aria-hidden="true"
            className="font-condensed text-sm font-bold uppercase tracking-[0.35em]"
            style={{ color: onSurface, opacity: 0.75 }}
          >
            Keep scrolling
          </p>
          <h2
            className="mt-2 min-h-[1.05em] font-condensed text-4xl font-bold uppercase leading-[1.02] sm:text-6xl lg:text-7xl"
            style={{ color: onSurface }}
          >
            <span className="sr-only">From the stack, onto your truck, on the road — we dispatch, you drive.</span>
            <span aria-hidden="true">
              <PhaseCaption key={phase.caption} text={phase.caption} />
            </span>
          </h2>
          <p
            aria-hidden="true"
            className="mt-3 min-h-[1.6em] text-lg font-medium sm:text-xl"
            style={{ color: onSurface, opacity: 0.8 }}
          >
            {phase.note}
          </p>
          </div>

          <div aria-hidden="true" className="mt-2 sm:mt-4">
            <JourneyScene p={p} dark={dark} />
          </div>

          <div>
          {/* service words stagger in as the truck drives */}
          <ul aria-hidden="true" className="flex min-h-[3.4em] flex-wrap content-start gap-x-7 gap-y-1.5 font-condensed text-lg font-bold uppercase tracking-wide sm:min-h-[1.7em] sm:text-2xl">
            {JOURNEY_SERVICES.map((s, i) => {
              const on = seg(p, 0.5 + i * 0.045, 0.56 + i * 0.045);
              return (
                <li
                  key={s}
                  className="flex items-center gap-2"
                  style={{
                    color: onSurface,
                    opacity: on * (1 - seg(p, 0.68, 0.76)),
                    transform: `translateY(${(1 - on) * 16}px)`,
                  }}
                >
                  <span className="h-2 w-2 shrink-0 bg-[#c8102e]" /> {s}
                </li>
              );
            })}
          </ul>
          {/* step rail: where the container is in its journey */}
          <ol aria-hidden="true" className="mt-5 flex items-center gap-2 font-condensed text-sm font-bold uppercase tracking-[0.18em] sm:gap-3 sm:text-base">
            {JOURNEY_STEPS.map((step, i) => {
              const activeStep = Math.min(3, Math.floor(p * 4));
              const on = i <= activeStep;
              return (
                <li key={step} className="flex items-center gap-2 sm:gap-3">
                  <span
                    className="flex items-center gap-2"
                    style={{
                      color: on ? "#c8102e" : onSurface,
                      opacity: on ? 1 : 0.45,
                    }}
                  >
                    <span className={`flex h-6 w-6 items-center justify-center rounded-full border-2 text-[0.6875rem] ${on ? "border-[#c8102e]" : "border-current"}`}>
                      {i + 1}
                    </span>
                    <span className="hidden min-[420px]:inline">{step}</span>
                  </span>
                  {i < JOURNEY_STEPS.length - 1 ? (
                    <span className="h-px w-5 bg-current opacity-30 sm:w-10" style={{ color: onSurface }} />
                  ) : null}
                </li>
              );
            })}
          </ol>
          </div>
        </div>

        {/* final light panel the doors open onto */}
        <div
          aria-hidden={finalOpacity < 0.5}
          className="absolute inset-0 flex flex-col items-center justify-center bg-[var(--color-night)] px-4 text-center"
          style={{ opacity: finalOpacity, pointerEvents: finalOpacity > 0.9 ? "auto" : "none" }}
        >
          <p className="font-condensed text-sm font-bold uppercase tracking-[0.35em] text-[#c8102e]">
            RoadxSolutions
          </p>
          <p className="mt-3 font-condensed text-5xl font-bold uppercase leading-[0.98] text-[var(--color-ink)] sm:text-7xl">
            We Dispatch.
            <span className="block text-[#c8102e]">You Drive.</span>
          </p>
          <p className="mt-4 max-w-md text-lg text-[var(--color-mist)]">
            Every service your truck needs is right below — loads, paperwork, compliance and support.
          </p>
          <span aria-hidden="true" className="rx-bob mt-7 text-3xl font-bold text-[#c8102e]">↓</span>
        </div>

        {/* two trailer-door panels: close over the scene, then open */}
        <div aria-hidden="true" className="pointer-events-none absolute inset-0 flex">
          <div
            className="relative flex w-1/2 items-center justify-end overflow-hidden border-r-4 border-[#c8102e]"
            style={{
              transform: `translateX(${-doorShift}%)`,
              backgroundColor: dark ? "#0a1f3d" : "#e2eaf4",
              backgroundImage: dark
                ? "repeating-linear-gradient(90deg, rgba(255,255,255,0.05) 0 3px, transparent 3px 56px)"
                : "repeating-linear-gradient(90deg, rgba(10,31,61,0.06) 0 3px, transparent 3px 56px)",
            }}
          >
            <span className="pr-1 font-condensed text-4xl font-bold text-[var(--rx-inverse-ink)] sm:text-6xl">Roadx</span>
          </div>
          <div
            className="relative flex w-1/2 items-center justify-start overflow-hidden border-l-4 border-[#c8102e]"
            style={{
              transform: `translateX(${doorShift}%)`,
              backgroundColor: dark ? "#0a1f3d" : "#e2eaf4",
              backgroundImage: dark
                ? "repeating-linear-gradient(90deg, rgba(255,255,255,0.05) 0 3px, transparent 3px 56px)"
                : "repeating-linear-gradient(90deg, rgba(10,31,61,0.06) 0 3px, transparent 3px 56px)",
            }}
          >
            <span className="pl-1 font-condensed text-4xl font-bold text-[var(--rx-inverse-ink)] sm:text-6xl">Solutions</span>
          </div>
        </div>

        {/* progress + skip */}
        <div aria-hidden="true" className="absolute inset-x-0 bottom-0 h-1" style={{ backgroundColor: dark ? "rgba(255,255,255,0.15)" : "rgba(10,31,61,0.15)" }}>
          <div className="h-full bg-[#c8102e]" style={{ width: `${p * 100}%` }} />
        </div>
        <button
          type="button"
          onClick={onSkip}
          className="absolute bottom-4 left-4 z-10 rounded-md bg-[var(--accent)] px-4 py-2 font-condensed text-base font-bold uppercase tracking-wider text-[var(--on-accent)] shadow-lg shadow-black/30 hover:brightness-110"
        >
          Skip to Services ↓
        </button>
      </div>
    </section>
  );
}

/* --------------------- load scan + label match-cut ------------------------ */
//
// Added 2026-12-21 at the owner's request, inspired by the Elypt
// logistics reel he sent (scroll turns the truck, an electric-blue
// wireframe scan reveals the cargo inside the trailer, then the
// camera zooms into one box label and match-cuts to the next scene).
// Inspiration only — the artwork, words and timing here are
// RoadxSolutions' own, and it follows the same rules as the journey
// above: one inline SVG plus CSS transforms/opacity driven by scroll
// progress, no 3D, no libraries, cheap on phones, and a still,
// fully-readable version for prefers-reduced-motion.
//
// Act 1 — the x-ray scan: a blue scan beam sweeps the trailer from
// rear doors to cab; everything behind the beam becomes a wireframe
// with the pallets, crates and drums inside in clear view, and the
// checks under the truck light up as the beam passes them.
// Act 2 — the zoom match-cut: the camera pushes into the shipping
// label on the centre crate until the label fills the frame, then it
// cuts to that same label at reading size, carrying the visitor into
// the Why RoadxSolutions section below.

const SCAN_BLUE = "#38bdf8";
const SCAN_BLUE_SOFT = "rgba(56,189,248,0.55)";

const SCAN_CHECKS = [
  { label: "Broker credit checked", at: 0.3 },
  { label: "Load details confirmed", at: 0.62 },
  { label: "Paperwork handled", at: 0.95 },
];

/** Cargo boxes in the trailer, [x, y, w, h] — floor is y=372. */
const CARGO_BOXES: Array<[number, number, number, number]> = [
  [92, 292, 118, 80], [98, 224, 106, 68], [106, 166, 90, 58],
  [226, 282, 102, 90], [232, 206, 90, 76],
  [344, 300, 126, 72], [350, 232, 114, 68], [358, 172, 98, 60],
  [545, 158, 110, 64],
  [688, 290, 96, 82], [694, 220, 84, 70],
  [796, 306, 62, 66], [800, 246, 54, 60],
];
const PALLET_XS: Array<[number, number]> = [
  [90, 122], [224, 106], [342, 130], [527, 146], [686, 100], [794, 66],
];
/** Deterministic barcode bar widths for the shipping label. */
const BARCODE = [3, 1, 2, 1, 1, 3, 2, 1, 4, 1, 1, 2, 3, 1, 1, 1, 2, 4, 1, 2, 1, 3, 1, 1, 2, 1, 3, 2, 1, 1];

function SolidWheel({ cx, cy, r }: { cx: number; cy: number; r: number }) {
  return (
    <g>
      <circle cx={cx} cy={cy} r={r} fill="#101826" />
      <circle cx={cx} cy={cy} r={r - 5} fill="none" stroke="rgba(255,255,255,0.22)" strokeWidth={3} />
      <circle cx={cx} cy={cy} r={r * 0.52} fill="#cbd5e1" />
      <circle cx={cx} cy={cy} r={r * 0.52} fill="none" stroke="#64748b" strokeWidth={2} />
      {Array.from({ length: 8 }, (_, i) => {
        const a = (i / 8) * Math.PI * 2;
        return (
          <circle
            key={i}
            cx={cx + Math.cos(a) * r * 0.36}
            cy={cy + Math.sin(a) * r * 0.36}
            r={3.2}
            fill="#475569"
          />
        );
      })}
      <circle cx={cx} cy={cy} r={r * 0.17} fill="#c8102e" />
    </g>
  );
}

function WireWheel({ cx, cy, r }: { cx: number; cy: number; r: number }) {
  return (
    <g fill="rgba(5,20,38,0.92)" stroke={SCAN_BLUE} strokeWidth={2.5}>
      <circle cx={cx} cy={cy} r={r} />
      <circle cx={cx} cy={cy} r={r * 0.55} fill="none" stroke={SCAN_BLUE_SOFT} />
      <circle cx={cx} cy={cy} r={r * 0.18} fill="none" />
      {Array.from({ length: 6 }, (_, i) => {
        const a = (i / 6) * Math.PI * 2;
        return (
          <line
            key={i}
            x1={cx + Math.cos(a) * r * 0.18}
            y1={cy + Math.sin(a) * r * 0.18}
            x2={cx + Math.cos(a) * r * 0.92}
            y2={cy + Math.sin(a) * r * 0.92}
            stroke={SCAN_BLUE_SOFT}
            strokeWidth={2}
          />
        );
      })}
    </g>
  );
}

/**
 * The shipping label on the centre crate. Its centre sits exactly on
 * the viewBox centre (600, 280) so the Act-2 zoom is a plain CSS
 * scale from the middle of the frame — no measuring, no drift.
 */
function CrateLabel() {
  let bx = 558;
  return (
    <g>
      <rect x={545} y={240} width={110} height={80} rx={3} fill="#f8fafc" stroke="rgba(10,31,61,0.35)" strokeWidth={1.5} />
      <path d="M545 243 Q545 240 548 240 L652 240 Q655 240 655 243 L655 256 L545 256 Z" fill="#c8102e" />
      <text x={552} y={252} fill="#ffffff" fontSize={11.5} fontWeight={700} fontFamily="'Barlow Condensed', sans-serif" letterSpacing={0.6}>
        RoadxSolutions
      </text>
      <text x={552} y={274} fill="#0a1f3d" fontSize={15} fontWeight={700} fontFamily="'Barlow Condensed', sans-serif" letterSpacing={1}>
        YOUR FREIGHT
      </text>
      <rect x={552} y={280} width={62} height={4} fill="#94a3b8" />
      <rect x={552} y={288} width={44} height={4} fill="#cbd5e1" />
      <g fill="#0a1f3d">
        {BARCODE.map((w, i) => {
          const x = bx;
          bx += w + 1.6;
          return i % 2 === 0 ? <rect key={i} x={x} y={298} width={w} height={15} /> : null;
        })}
      </g>
    </g>
  );
}

/**
 * The truck at scan progress `scan` (0 = solid trailer, 1 = fully
 * x-rayed). `beamOpacity` fades the beam and HUD out once the zoom
 * takes over; the static reduced-motion version passes scan=1 with
 * the beam hidden.
 */
function ScanTruck({
  scan,
  beamOpacity = 1,
  dark = false,
}: {
  scan: number;
  beamOpacity?: number;
  dark?: boolean;
}) {
  const beamX = lerp(44, 898, scan);
  const hud = seg(scan, 0.01, 0.08) * beamOpacity;
  const line = dark ? "rgba(255,255,255,0.55)" : "rgba(10,31,61,0.45)";
  const pct = String(Math.round(scan * 100)).padStart(3, "0");

  return (
    <svg viewBox="0 0 1200 560" className="h-auto w-full" aria-hidden="true">
      <defs>
        <linearGradient id="rx-trailer-face" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#ffffff" />
          <stop offset="78%" stopColor="#e6edf5" />
          <stop offset="100%" stopColor="#c9d6e6" />
        </linearGradient>
        <linearGradient id="rx-xray-face" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#0a2444" />
          <stop offset="100%" stopColor="#04101f" />
        </linearGradient>
        <linearGradient id="rx-beam-glow" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0%" stopColor="rgba(56,189,248,0)" />
          <stop offset="82%" stopColor="rgba(56,189,248,0.28)" />
          <stop offset="100%" stopColor="rgba(125,211,252,0.55)" />
        </linearGradient>
        <clipPath id="rx-scan-clip">
          <rect x={0} y={0} width={beamX} height={560} />
        </clipPath>
      </defs>

      {/* ground shadow + road */}
      <ellipse cx={600} cy={484} rx={540} ry={16} fill={dark ? "rgba(0,0,0,0.5)" : "rgba(10,31,61,0.16)"} />
      <line x1={0} y1={480} x2={1200} y2={480} stroke={line} strokeWidth={3} />
      <g stroke="#c8102e" strokeWidth={6} strokeLinecap="round" opacity={0.85}>
        {Array.from({ length: 10 }, (_, i) => (
          <line key={i} x1={i * 132 + 8} y1={506} x2={i * 132 + 70} y2={506} />
        ))}
      </g>

      {/* ------- solid trailer (what everyone sees from the road) ------- */}
      <g>
        <rect x={70} y={105} width={800} height={285} rx={10} fill="url(#rx-trailer-face)" stroke="rgba(10,31,61,0.4)" strokeWidth={2.5} />
        {Array.from({ length: 19 }, (_, i) => (
          <line key={i} x1={112 + i * 40} y1={112} x2={112 + i * 40} y2={383} stroke="rgba(10,31,61,0.09)" strokeWidth={6} />
        ))}
        <rect x={70} y={105} width={800} height={12} fill="#0a1f3d" />
        <rect x={70} y={117} width={800} height={5} fill="#c8102e" />
        {/* rear doors + front post */}
        <rect x={70} y={105} width={26} height={285} fill="rgba(10,31,61,0.14)" />
        {[150, 240, 330].map((y) => (
          <rect key={y} x={66} y={y} width={12} height={26} rx={3} fill="#64748b" />
        ))}
        <rect x={846} y={105} width={24} height={285} fill="rgba(10,31,61,0.12)" />
        {/* branding */}
        <text x={470} y={232} textAnchor="middle" fill="#0a1f3d" fontSize={72} fontWeight={700} fontFamily="'Barlow Condensed', sans-serif" letterSpacing={1}>
          Roadx<tspan fill="#c8102e">Solutions</tspan>
        </text>
        <path d="M238 254 Q470 236 702 254 L702 262 Q470 246 238 262 Z" fill="#c8102e" />
        <text x={470} y={294} textAnchor="middle" fill="#43536a" fontSize={21} fontWeight={600} fontFamily="'Barlow Condensed', sans-serif" letterSpacing={7}>
          SMART DISPATCH · STRONGER PROFITS
        </text>
        {/* rivets + reflective tape + marker lights */}
        {Array.from({ length: 20 }, (_, i) => (
          <circle key={i} cx={92 + i * 40} cy={134} r={2.6} fill="rgba(10,31,61,0.35)" />
        ))}
        {Array.from({ length: 13 }, (_, i) => (
          <rect key={i} x={86 + i * 60} y={368} width={30} height={9} fill={i % 2 === 0 ? "#c8102e" : "#e2e8f0"} stroke="rgba(10,31,61,0.2)" />
        ))}
        <rect x={70} y={390} width={800} height={14} fill="#33465f" />
        <rect x={120} y={404} width={14} height={44} fill="#475569" />
        <rect x={104} y={444} width={46} height={8} rx={2} fill="#475569" />
        <g stroke="#475569" strokeWidth={7}>
          <line x1={806} y1={404} x2={806} y2={448} />
          <line x1={806} y1={448} x2={782} y2={448} />
        </g>
        <SolidWheel cx={222} cy={442} r={38} />
        <SolidWheel cx={304} cy={442} r={38} />
      </g>

      {/* ------- cab (stays solid — the scan is about the load) ------- */}
      <g>
        <rect x={884} y={150} width={13} height={250} rx={5} fill="#94a3b8" />
        <rect x={882} y={138} width={17} height={20} rx={4} fill="#64748b" />
        <path d="M902 168 L902 132 Q902 118 918 116 L968 112 Q986 112 992 128 L1006 166 Z" fill="#dbe4ef" stroke="rgba(10,31,61,0.3)" strokeWidth={2} />
        <path
          d="M900 452 L900 182 Q900 162 922 160 L982 157 Q1008 157 1022 182 L1058 248 Q1066 262 1084 267 L1132 282 Q1150 288 1150 312 L1150 452 Z"
          fill="url(#rx-trailer-face)"
          stroke="rgba(10,31,61,0.4)"
          strokeWidth={2.5}
        />
        <path d="M990 178 L1010 178 Q1018 178 1026 194 L1050 240 L990 240 Z" fill="#0a1f3d" />
        <rect x={916} y={178} width={58} height={62} rx={6} fill="#0a1f3d" />
        <path d="M916 240 L974 178 L990 178 L934 240 Z" fill="rgba(125,211,252,0.35)" />
        <rect x={908} y={168} width={76} height={238} rx={8} fill="none" stroke="rgba(10,31,61,0.25)" strokeWidth={2.5} />
        <rect x={962} y={258} width={18} height={6} rx={3} fill="#475569" />
        <text x={946} y={330} textAnchor="middle" fill="#c8102e" fontSize={44} fontWeight={700} fontFamily="'Barlow Condensed', sans-serif">
          RX
        </text>
        <path d="M900 372 L1150 348 L1150 374 L900 398 Z" fill="#c8102e" />
        <rect x={1118} y={300} width={32} height={52} rx={5} fill="#33465f" />
        {[308, 320, 332, 344].map((y) => (
          <line key={y} x1={1122} y1={y} x2={1146} y2={y} stroke="rgba(255,255,255,0.5)" strokeWidth={3} />
        ))}
        <path d="M1078 306 L1112 300 L1112 322 L1082 326 Q1074 318 1078 306 Z" fill="#ffd34d" stroke="rgba(10,31,61,0.3)" />
        <rect x={1106} y={398} width={50} height={34} rx={6} fill="#64748b" />
        <rect x={992} y={404} width={86} height={40} rx={18} fill="#b6c4d6" stroke="rgba(10,31,61,0.3)" strokeWidth={2} />
        <rect x={912} y={412} width={64} height={10} fill="#475569" />
        <rect x={920} y={430} width={56} height={10} fill="#475569" />
        <circle cx={958} cy={452} r={46} fill={dark ? "#071630" : "#e3ecf6"} />
        <circle cx={1096} cy={452} r={44} fill={dark ? "#071630" : "#e3ecf6"} />
        <SolidWheel cx={958} cy={442} r={38} />
        <SolidWheel cx={1096} cy={444} r={36} />
      </g>

      {/* ------- x-ray trailer, revealed behind the beam ------- */}
      <g clipPath="url(#rx-scan-clip)">
        <rect x={70} y={105} width={800} height={285} rx={10} fill="url(#rx-xray-face)" />
        {/* scanner grid */}
        {Array.from({ length: 20 }, (_, i) => (
          <line key={`v${i}`} x1={110 + i * 40} y1={108} x2={110 + i * 40} y2={387} stroke="rgba(56,189,248,0.13)" strokeWidth={1.5} />
        ))}
        {Array.from({ length: 7 }, (_, i) => (
          <line key={`h${i}`} x1={73} y1={145 + i * 40} x2={867} y2={145 + i * 40} stroke="rgba(56,189,248,0.13)" strokeWidth={1.5} />
        ))}
        {/* wireframe shell: ribs, rails, rear-door frame */}
        <g stroke={SCAN_BLUE} strokeWidth={2.5} fill="none">
          <rect x={70} y={105} width={800} height={285} rx={10} strokeWidth={3.5} />
          <line x1={70} y1={126} x2={870} y2={126} stroke={SCAN_BLUE_SOFT} />
          <line x1={70} y1={372} x2={870} y2={372} strokeWidth={3} />
          {Array.from({ length: 9 }, (_, i) => (
            <line key={i} x1={150 + i * 80} y1={105} x2={150 + i * 80} y2={390} stroke="rgba(56,189,248,0.4)" strokeWidth={2} />
          ))}
          <rect x={70} y={105} width={26} height={285} stroke={SCAN_BLUE_SOFT} />
          <line x1={70} y1={105} x2={96} y2={390} stroke="rgba(56,189,248,0.35)" />
          <line x1={96} y1={105} x2={70} y2={390} stroke="rgba(56,189,248,0.35)" />
        </g>
        {/* e-track rail the straps clip into */}
        <line x1={86} y1={152} x2={854} y2={152} stroke="rgba(125,211,252,0.6)" strokeWidth={3} strokeDasharray="10 8" />

        {/* pallets */}
        <g stroke={SCAN_BLUE} strokeWidth={2.5} fill="rgba(56,189,248,0.1)">
          {PALLET_XS.map(([x, w]) => (
            <g key={x}>
              <rect x={x} y={372} width={w} height={8} />
              <rect x={x + 4} y={380} width={12} height={8} />
              <rect x={x + w / 2 - 6} y={380} width={12} height={8} />
              <rect x={x + w - 16} y={380} width={12} height={8} />
            </g>
          ))}
        </g>
        {/* cargo boxes */}
        {CARGO_BOXES.map(([x, y, w, h], i) => (
          <g key={i}>
            <rect x={x} y={y} width={w} height={h} fill={i % 3 === 0 ? "rgba(56,189,248,0.2)" : "rgba(56,189,248,0.1)"} stroke={SCAN_BLUE} strokeWidth={2.5} />
            <line x1={x + w / 2} y1={y} x2={x + w / 2} y2={y + h} stroke="rgba(125,211,252,0.45)" strokeWidth={2} />
            <line x1={x} y1={y + 12} x2={x + w} y2={y + 12} stroke="rgba(125,211,252,0.35)" strokeWidth={2} />
          </g>
        ))}
        {/* drums beside the centre crate */}
        {[482, 482].map((x, i) => (
          <g key={i} stroke={SCAN_BLUE} strokeWidth={2.5} fill="rgba(56,189,248,0.12)">
            <rect x={x} y={i === 0 ? 292 : 212} width={40} height={80} />
            <ellipse cx={x + 20} cy={i === 0 ? 292 : 212} rx={20} ry={6} fill="rgba(56,189,248,0.25)" />
            <line x1={x} y1={(i === 0 ? 292 : 212) + 26} x2={x + 40} y2={(i === 0 ? 292 : 212) + 26} stroke="rgba(125,211,252,0.5)" />
            <line x1={x} y1={(i === 0 ? 292 : 212) + 54} x2={x + 40} y2={(i === 0 ? 292 : 212) + 54} stroke="rgba(125,211,252,0.5)" />
          </g>
        ))}
        {/* load straps over the stacks */}
        <g stroke="rgba(125,211,252,0.75)" strokeWidth={2.5} strokeDasharray="7 6">
          <line x1={151} y1={152} x2={151} y2={372} />
          <line x1={407} y1={152} x2={407} y2={372} />
          <line x1={736} y1={152} x2={736} y2={372} />
        </g>
        {/* the centre crate the camera dives into */}
        <g>
          <rect x={529} y={222} width={142} height={150} fill="rgba(56,189,248,0.16)" stroke="#7dd3fc" strokeWidth={3.5} />
          <g stroke="rgba(125,211,252,0.7)" strokeWidth={3}>
            <line x1={529} y1={240} x2={671} y2={240} />
            <line x1={529} y1={354} x2={671} y2={354} />
            <line x1={547} y1={222} x2={547} y2={372} />
            <line x1={653} y1={222} x2={653} y2={372} />
            <line x1={529} y1={372} x2={671} y2={222} stroke="rgba(125,211,252,0.35)" />
          </g>
          <CrateLabel />
        </g>
        {/* chassis + wireframe tandem */}
        <rect x={70} y={390} width={800} height={14} fill="rgba(5,20,38,0.92)" stroke={SCAN_BLUE_SOFT} strokeWidth={2} />
        <WireWheel cx={222} cy={442} r={38} />
        <WireWheel cx={304} cy={442} r={38} />
        {/* inspection points the beam wakes up */}
        {[[151, 196], [407, 202], [600, 186], [736, 252]].map(([x, y]) => (
          <g key={x} opacity={beamX > (x ?? 0) + 6 ? 1 : 0}>
            <circle cx={x} cy={y} r={13} fill="none" stroke="rgba(125,211,252,0.6)" strokeWidth={2} />
            <circle cx={x} cy={y} r={5} fill="#7dd3fc" />
          </g>
        ))}
      </g>

      {/* ------- the beam + scanner HUD ------- */}
      <g opacity={hud}>
        <g stroke={SCAN_BLUE} strokeWidth={4} fill="none" strokeLinecap="round">
          <path d="M48 128 L48 84 L92 84" />
          <path d="M848 84 L892 84 L892 128" />
          <path d="M48 366 L48 410 L92 410" />
          <path d="M848 410 L892 410 L892 366" />
        </g>
        <text x={48} y={66} fill={dark ? "#7dd3fc" : "#0369a1"} fontSize={24} fontWeight={700} fontFamily="'Barlow Condensed', sans-serif" letterSpacing={4}>
          {scan >= 0.999 ? "LOAD SCAN · COMPLETE" : `LOAD SCAN · ${pct}%`}
        </text>
        <text x={892} y={66} textAnchor="end" fill={dark ? "rgba(125,211,252,0.75)" : "rgba(3,105,161,0.8)"} fontSize={20} fontWeight={600} fontFamily="'Barlow Condensed', sans-serif" letterSpacing={4}>
          DRY VAN — LOAD VIEW
        </text>
      </g>
      <g opacity={beamOpacity * (1 - seg(scan, 0.985, 1)) * seg(scan, 0.005, 0.05)}>
        <rect x={beamX - 84} y={92} width={84} height={372} fill="url(#rx-beam-glow)" />
        <line x1={beamX} y1={86} x2={beamX} y2={470} stroke="rgba(56,189,248,0.4)" strokeWidth={12} />
        <line x1={beamX} y1={86} x2={beamX} y2={470} stroke="#7dd3fc" strokeWidth={3.5} />
        <path d={`M${beamX - 13} 72 L${beamX + 13} 72 L${beamX} 90 Z`} fill="#0284c7" />
        <path d={`M${beamX - 13} 484 L${beamX + 13} 484 L${beamX} 466 Z`} fill="#0284c7" />
      </g>
    </svg>
  );
}

/** The checks under the truck, lighting up as the beam passes. */
function ScanChecks({ scan }: { scan: number }) {
  return (
    <ul className="flex flex-wrap items-center justify-center gap-2 sm:gap-3">
      {SCAN_CHECKS.map((c) => {
        const on = scan >= c.at;
        return (
          <li
            key={c.label}
            className="flex items-center gap-2 rounded-full border px-3.5 py-2 font-condensed text-base font-bold uppercase tracking-wide sm:text-lg"
            style={{
              borderColor: on ? "rgba(2,132,199,0.65)" : "var(--rx-inverse-border)",
              backgroundColor: on ? "rgba(56,189,248,0.14)" : "transparent",
              color: "var(--rx-inverse-ink)",
              opacity: on ? 1 : 0.45,
            }}
          >
            <span
              aria-hidden="true"
              className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[0.6875rem] font-bold text-white"
              style={{ backgroundColor: on ? "#0284c7" : "rgba(100,116,139,0.55)" }}
            >
              ✓
            </span>
            {c.label}
          </li>
        );
      })}
    </ul>
  );
}

/**
 * The shipping label at reading size — where the zoom lands. It stays
 * paper-white in both themes, like the RX logo plate: it is a label
 * stuck on a crate, not a section surface.
 */
function FreightLabelCard() {
  return (
    <div className="w-[min(92vw,34rem)] overflow-hidden rounded-lg bg-[#f8fafc] text-left shadow-[0_30px_80px_rgba(4,16,31,0.45)] ring-1 ring-black/15">
      <div className="flex items-center justify-between gap-4 bg-[#c8102e] px-6 py-3 text-white">
        <span className="font-condensed text-2xl font-bold tracking-wide">RoadxSolutions</span>
        <span className="font-condensed text-sm font-bold uppercase tracking-[0.3em]">Dispatch</span>
      </div>
      <div className="px-6 pb-6 pt-5 sm:px-8 sm:pb-7">
        <p className="font-condensed text-sm font-bold uppercase tracking-[0.3em] text-[#0369a1]">
          From one box to the whole road
        </p>
        <p className="mt-2 font-condensed text-4xl font-bold uppercase leading-[1.0] text-[#0a1f3d] sm:text-5xl">
          Your Freight. <span className="text-[#c8102e]">Our Responsibility.</span>
        </p>
        <p className="mt-3 text-[1.0625rem] leading-relaxed text-[#33465f]">
          One dispatcher who knows your truck, your lanes and your home
          time — and treats every load like it is our own.
        </p>
        <div className="mt-6 flex items-end justify-between gap-4 border-t border-dashed border-[#94a3b8] pt-4">
          <div aria-hidden="true" className="flex h-10 items-stretch gap-[2px]">
            {BARCODE.map((w, i) =>
              i % 2 === 0 ? (
                <span key={i} className="bg-[#0a1f3d]" style={{ width: `${w * 2}px` }} />
              ) : (
                <span key={i} style={{ width: `${w * 2}px` }} />
              ),
            )}
          </div>
          <p className="text-right font-condensed text-sm font-bold uppercase leading-tight tracking-[0.18em] text-[#43536a]">
            Handle
            <br />
            with care
          </p>
        </div>
      </div>
    </div>
  );
}

/**
 * The load-scan sequence between Truck Types and Why RoadxSolutions:
 * x-ray scan first, then the zoom into the crate label that
 * match-cuts to the label card and hands over to the section below.
 */
export function LoadScanStory({ onSkip, dark = false }: { onSkip: () => void; dark?: boolean }) {
  const reduced = usePrefersReducedMotion();
  const { ref: sectionRef, p } = useScrollProgress<HTMLElement>(!reduced);

  const heading = (
    <>
      <p className="font-condensed text-sm font-bold uppercase tracking-[0.35em] text-[#c8102e]">
        Load Visibility
      </p>
      <h2 className="mt-2 font-condensed text-4xl font-bold uppercase leading-[1.02] text-[var(--rx-inverse-ink)] sm:text-6xl lg:text-7xl">
        Every Load, <span style={{ color: dark ? "#38bdf8" : "#0369a1" }}>In Clear View.</span>
      </h2>
      <p className="mx-auto mt-3 max-w-xl text-base font-medium text-[var(--rx-inverse-muted)] sm:text-lg">
        Before your wheels roll, we check the broker, confirm the load
        details and handle the paperwork — no surprises on the road.
      </p>
    </>
  );

  if (reduced) {
    // Static fallback: the finished x-ray and the label, both fully
    // readable, no sticky scroll track to travel through.
    return (
      <section aria-label="Every load in clear view" className="relative overflow-hidden bg-[var(--rx-inverse-bg)] py-14 sm:py-20">
        <div className="relative mx-auto max-w-6xl px-4 text-center">
          {heading}
          <div className="mt-6">
            <ScanTruck scan={1} beamOpacity={0} dark={dark} />
          </div>
          <p className="sr-only">
            X-ray view of a RoadxSolutions trailer: pallets, crates and
            drums secured inside, with a shipping label on the centre crate.
          </p>
          <div className="mt-4">
            <ScanChecks scan={1} />
          </div>
          <div className="mt-10 flex justify-center">
            <FreightLabelCard />
          </div>
        </div>
      </section>
    );
  }

  const scan = seg(p, 0.07, 0.46);
  const zoom = seg(p, 0.56, 0.82);
  const cardIn = seg(p, 0.825, 0.895);
  const chromeOut = seg(p, 0.53, 0.63);
  const truckScale = 1 + zoom * zoom * 6.2;

  return (
    <section
      ref={sectionRef}
      aria-label="Scroll animation: an x-ray scan reveals the cargo inside a RoadxSolutions trailer, then the camera zooms into the shipping label"
      className="relative h-[320svh] sm:h-[340svh]"
    >
      <div
        className="rx-journey-stage sticky top-16 h-[calc(100svh-4rem)] overflow-hidden"
        style={{
          background: dark
            ? "linear-gradient(180deg, #0a1f3d 0%, #061426 60%, #071630 100%)"
            : "linear-gradient(180deg, #eef3f9 0%, #dfe9f4 60%, #eef2f8 100%)",
        }}
      >
        <span
          aria-hidden="true"
          className="pointer-events-none absolute left-0 top-[4%] select-none whitespace-nowrap font-condensed text-[24vw] font-bold uppercase leading-none lg:text-[15rem]"
          style={{
            color: dark ? "#ffffff" : "#0a1f3d",
            opacity: 0.055 * (1 - zoom),
            transform: `translateX(${-p * 10}%)`,
          }}
        >
          Clear View
        </span>

        {/* the truck, centred so the crate label is the exact middle
            of the frame the zoom pushes into. On phones it runs wider
            than the screen on purpose — a cinematic crop keeps the
            cargo readable instead of shrinking the whole truck. */}
        <div className="absolute inset-0 flex items-center justify-center">
          <div
            className="w-[120%] max-w-none shrink-0 sm:w-full sm:max-w-6xl sm:px-4"
            style={{
              transform: `scale(${truckScale})`,
              opacity: 1 - seg(p, 0.795, 0.85),
              // No will-change here on purpose: promoting the SVG to
              // its own layer freezes its raster at 1x, and the zoom
              // then stretches a bitmap instead of redrawing vectors.
            }}
          >
            <ScanTruck scan={scan} beamOpacity={1 - seg(p, 0.52, 0.6)} dark={dark} />
          </div>
        </div>

        <div
          className="absolute inset-x-0 top-0 px-4 pt-7 text-center sm:pt-10"
          style={{
            opacity: 1 - chromeOut,
            transform: `translateY(${-chromeOut * 26}px)`,
            pointerEvents: chromeOut > 0.5 ? "none" : "auto",
          }}
        >
          {heading}
        </div>

        <div
          className="absolute inset-x-0 bottom-16 px-4 sm:bottom-20"
          style={{ opacity: 1 - chromeOut, transform: `translateY(${chromeOut * 20}px)` }}
        >
          <ScanChecks scan={scan} />
        </div>

        {/* match-cut: the label the zoom filled the frame with, now at
            reading size, handing over to Why RoadxSolutions below */}
        <div
          className="absolute inset-0 flex flex-col items-center justify-center px-4"
          style={{
            opacity: cardIn,
            transform: `scale(${0.9 + cardIn * 0.1})`,
            pointerEvents: "none",
          }}
        >
          <FreightLabelCard />
          <p
            className="mt-7 font-condensed text-base font-bold uppercase tracking-[0.3em] text-[var(--rx-inverse-muted)]"
            style={{ opacity: seg(p, 0.88, 0.95) }}
          >
            Why carriers choose RoadxSolutions
          </p>
          <span
            aria-hidden="true"
            className="rx-bob mt-2 text-3xl font-bold text-[#c8102e]"
            style={{ opacity: seg(p, 0.88, 0.95) }}
          >
            ↓
          </span>
        </div>

        <div aria-hidden="true" className="absolute inset-x-0 bottom-0 h-1" style={{ backgroundColor: dark ? "rgba(255,255,255,0.15)" : "rgba(10,31,61,0.15)" }}>
          <div className="h-full bg-[#0284c7]" style={{ width: `${p * 100}%` }} />
        </div>
        <button
          type="button"
          onClick={onSkip}
          className="absolute bottom-4 left-4 z-10 rounded-md bg-[var(--accent)] px-4 py-2 font-condensed text-base font-bold uppercase tracking-wider text-[var(--on-accent)] shadow-lg shadow-black/30 hover:brightness-110"
          style={{ opacity: 1 - seg(p, 0.86, 0.94), pointerEvents: p > 0.9 ? "none" : "auto" }}
        >
          Skip to Why Us ↓
        </button>
      </div>
    </section>
  );
}
