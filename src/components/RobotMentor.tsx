import React, { useState } from "react";

interface RobotMentorProps {
  lines: string[];
  sizeClass?: string;
  externalBubbleText?: string | null;
  onInteract?: (line: string) => void;
  variant?: "hero" | "voice" | "onboarding";
}

export const RobotMentor: React.FC<RobotMentorProps> = ({
  lines,
  sizeClass = "w-56 h-56 sm:w-64 sm:h-64",
  externalBubbleText = null,
  onInteract,
  variant = "hero",
}) => {
  const [lineIndex, setLineIndex] = useState(0);
  const [tilt, setTilt] = useState({ rx: 0, ry: 0, scale: 1 });
  const [imgFailed, setImgFailed] = useState(false);

  const activeText = externalBubbleText ?? lines[lineIndex % lines.length] ?? "Need our help now? Tap me!";

  const handlePointerMove = (e: React.PointerEvent<HTMLButtonElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const x = (e.clientX - rect.left) / rect.width - 0.5;
    const y = (e.clientY - rect.top) / rect.height - 0.5;
    setTilt({
      rx: Number((-y * 22).toFixed(1)),
      ry: Number((x * 22).toFixed(1)),
      scale: 1.05,
    });
  };

  const handlePointerLeave = () => {
    setTilt({ rx: 0, ry: 0, scale: 1 });
  };

  const handleClick = () => {
    const nextIdx = (lineIndex + 1) % Math.max(1, lines.length);
    setLineIndex(nextIdx);
    setTilt({ rx: 0, ry: 18, scale: 1.08 });
    window.setTimeout(() => {
      setTilt({ rx: 0, ry: 0, scale: 1 });
    }, 200);
    if (onInteract && lines[nextIdx]) {
      onInteract(lines[nextIdx]);
    }
  };

  return (
    <div className="flex flex-col items-center justify-end relative [perspective:900px]">
      <div className="relative z-10 mb-2 rounded-full bg-light-surface-container-lowest dark:bg-dark-surface-container-high border border-light-outline-variant dark:border-dark-outline-variant px-4 py-1.5 shadow-sm max-w-[290px] text-center">
        <span className="font-label text-xs sm:text-[13px] font-semibold text-light-on-surface dark:text-dark-on-surface leading-snug block">
          {activeText}
        </span>
      </div>

      <button
        type="button"
        onClick={handleClick}
        onPointerMove={handlePointerMove}
        onPointerLeave={handlePointerLeave}
        aria-label="Interact with 3D caricature robot mentor"
        className={`relative ${sizeClass} flex items-center justify-center bg-transparent border-0 p-0 cursor-pointer focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-light-primary rounded-full`}
      >
        {!imgFailed ? (
          <img
            src="/assets/atelier/stitch_img_1_76f68ec0.png"
            alt="Interactive 3D caricature robot mentor blended into the warm study background"
            referrerPolicy="no-referrer"
            onError={() => setImgFailed(true)}
            style={{
              transform: `rotateY(${tilt.ry}deg) rotateX(${tilt.rx}deg) scale(${tilt.scale})`,
            }}
            className={`${sizeClass} object-cover transition-transform duration-150 ease-out [mask-image:radial-gradient(circle_at_center,black_52%,transparent_88%)] [-webkit-mask-image:radial-gradient(circle_at_center,black_52%,transparent_88%)]`}
          />
        ) : (
          <div
            style={{
              transform: `rotateY(${tilt.ry}deg) rotateX(${tilt.rx}deg) scale(${tilt.scale})`,
            }}
            className={`${sizeClass} rounded-full bg-light-surface-container-low dark:bg-dark-surface-container border border-light-outline-variant flex flex-col items-center justify-center gap-2 transition-transform duration-150`}
          >
            <span className="material-symbols-outlined text-5xl text-deep-mocha dark:text-dark-primary" aria-hidden="true">
              {variant === "voice" ? "graphic_eq" : "smart_toy"}
            </span>
            <span className="font-label text-xs font-semibold text-light-on-surface-variant">
              Atelier Mentor
            </span>
          </div>
        )}
      </button>
    </div>
  );
};
