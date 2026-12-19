import { FeatureHighlights } from "./FeatureHighlights";
import { ArchitectureVisual } from "./ArchitectureVisual";
import { TechStackBadges } from "./TechStackBadges";
import { TerminalDemo } from "./TerminalDemo";
import { useTranslation } from "react-i18next";
import { Reveal } from "./Reveal";

interface LandingProps {
  onTryDemo: () => void;
}

export function Landing({ onTryDemo }: LandingProps) {
  const { t } = useTranslation();
  return (
    <div className="w-full max-w-4xl flex flex-col items-center gap-16 py-8">
      <div className="text-center flex flex-col items-center gap-4">
        <span className="text-xs font-semibold uppercase tracking-wide text-[var(--color-accent)]">
          {t("landing.badge")}
        </span>
        <h2 className="text-3xl sm:text-4xl font-semibold text-[var(--color-text)] max-w-2xl">
          {t("landing.title")}
        </h2>
        <p className="text-lg text-[var(--color-text-muted)] max-w-xl">
          {t("landing.subtitle")}
        </p>

        <div className="flex flex-wrap items-center justify-center gap-3 mt-2">
          <button
            onClick={onTryDemo}
            className="clay clay-pressable clay-solid-accent text-white text-sm font-medium px-6 py-3"
          >
            {t("landing.try")}
          </button>
        </div>
      </div>

      <Reveal className="w-full flex justify-center">
        <TerminalDemo />
      </Reveal>

      <div id="features" className="w-full flex flex-col items-center gap-6 scroll-mt-24">
        <h3 className="text-xl font-semibold text-[var(--color-text)]">{t("landing.why")}</h3>
        <FeatureHighlights />
      </div>

      <div id="architecture" className="w-full flex flex-col items-center gap-6 scroll-mt-24">
        <h3 className="text-xl font-semibold text-[var(--color-text)]">{t("landing.how")}</h3>
        <Reveal className="w-full flex justify-center">
          <ArchitectureVisual />
        </Reveal>
      </div>

      <div className="w-full flex flex-col items-center gap-6">
        <h3 className="text-xl font-semibold text-[var(--color-text)]">{t("landing.built")}</h3>
        <Reveal>
          <TechStackBadges />
        </Reveal>
      </div>

      <div className="w-full h-px" style={{ background: "var(--color-border)" }} />
    </div>
  );
}
