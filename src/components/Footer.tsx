import { useTranslation } from "react-i18next";

const GITHUB_URL = "https://github.com/HarshPatil0804/Data-Analyst-AI-Agent";

interface FooterProps {
  onBackToTop: () => void;
}

export function Footer({ onBackToTop }: FooterProps) {
  const { t } = useTranslation();
  return (
    <footer className="w-full max-w-4xl flex flex-col items-center gap-4 py-10 text-center">
      <p className="text-sm text-[var(--color-text-muted)]">
        {t("footer.builtBy")}{" "}
        <a
          href="https://github.com/HarshPatil0804"
          target="_blank"
          rel="noopener noreferrer"
          className="font-medium text-[var(--color-accent)] hover:underline"
        >
          Harsh Patil
        </a>{" "}
        — {t("landing.badge")}.
      </p>
      <div className="flex items-center gap-4">
        <a
          href={GITHUB_URL}
          target="_blank"
          rel="noopener noreferrer"
          className="text-sm text-[var(--color-text-muted)] hover:text-[var(--color-accent)] transition-colors"
        >
          GitHub
        </a>
        <span className="text-[var(--color-border)]">·</span>
        <button
          onClick={onBackToTop}
          className="text-sm text-[var(--color-text-muted)] hover:text-[var(--color-accent)] transition-colors"
        >
          {t("footer.backToTop")}
        </button>
      </div>
      <p className="text-xs text-[var(--color-text-muted)] max-w-2xl">
        © {new Date().getFullYear()} · {t("footer.privacy")}
      </p>
    </footer>
  );
}
