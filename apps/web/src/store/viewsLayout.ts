import { ASIDE_MAX_WIDTH, ASIDE_MIN_WIDTH, asideSnapSizes, createAsideLayoutStore } from "./workspaceLayout";

export const viewsAsideSnapSizes = asideSnapSizes;
export { ASIDE_MIN_WIDTH, ASIDE_MAX_WIDTH };
export const useViewsLayoutStore = createAsideLayoutStore("querydeck:viewsLayout");
