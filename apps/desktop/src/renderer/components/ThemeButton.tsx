import { Monitor, Moon, Sun } from "lucide-react";

import { Button } from "@/components/ui/button";
import { applyTheme } from "@/lib/theme";

import type { Theme } from "../../shared/ipc";

// The shell's one setting, as an icon in the header: each click moves to the next
// theme (dark, light, system), applies it at once and saves it.

const NEXT: Record<Theme, Theme> = {
  dark: "light",
  light: "system",
  system: "dark",
};
const LABEL: Record<Theme, string> = {
  dark: "Dark",
  light: "Light",
  system: "System",
};
const ICON = { dark: Moon, light: Sun, system: Monitor };

export function ThemeButton({
  theme,
  onChange,
}: {
  theme: Theme;
  onChange: (theme: Theme) => void;
}) {
  const Icon = ICON[theme];
  return (
    <Button
      size="icon"
      variant="ghost"
      title={`Theme: ${LABEL[theme]}`}
      aria-label={`Theme: ${LABEL[theme]}. Change to ${LABEL[NEXT[theme]]}`}
      onClick={() => {
        const next = NEXT[theme];
        applyTheme(next);
        onChange(next);
        void window.rachetari.settings
          .save({ theme: next })
          .catch(() => undefined);
      }}
    >
      <Icon className="h-[18px] w-[18px]" aria-hidden />
      <span className="sr-only">Theme: {LABEL[theme]}</span>
    </Button>
  );
}
