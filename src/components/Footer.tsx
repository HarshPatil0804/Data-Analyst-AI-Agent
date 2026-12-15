const GITHUB_URL = "https://github.com/HarshPatil0804/Data-Analyst-AI-Agent";

interface FooterProps {
  onBackToTop: () => void;
}

export function Footer({ onBackToTop }: FooterProps) {
  return (
    <footer className="w-full max-w-4xl flex flex-col items-center gap-4 py-10 text-center">
      <p className="text-sm text-[var(--color-text-muted)]">
        Built by{" "}
        <a
          href="https://github.com/HarshPatil0804"
          target="_blank"
          rel="noopener noreferrer"
          className="font-medium text-[var(--color-accent)] hover:underline"
        >
          Harsh Patil
        </a>{" "}
        — zero-cost, client-side, self-correcting.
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
          Back to top ↑
        </button>
      </div>
      <p className="text-xs text-[var(--color-text-muted)] max-w-2xl">
        © {new Date().getFullYear()} · Datasets stay in your browser. Questions, column metadata
        and computed result previews are sent to the configured AI provider to generate answers.
        Optional history is stored in Supabase only when you log in.
      </p>
    </footer>
  );
}
