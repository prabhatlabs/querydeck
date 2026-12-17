import { createContext, useContext } from "react";

/** DOM id of the scrollable article column, shared by the layout and the topic page. */
export const HELP_SCROLL_ID = "help-scroll";

export interface HelpChromeValue {
  /** Heading the reader is currently looking at in the active topic. */
  activeHeadingId: string | null;
  setActiveHeadingId: (id: string | null) => void;
}

export const HelpChromeContext = createContext<HelpChromeValue>({
  activeHeadingId: null,
  setActiveHeadingId: () => {},
});

export function useHelpChrome(): HelpChromeValue {
  return useContext(HelpChromeContext);
}
