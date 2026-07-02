/// <reference types="vite/client" />

import type { CourseBinderApi } from "../electron/preload/preload";

declare global {
  interface Window {
    courseBinder: CourseBinderApi;
  }
}
