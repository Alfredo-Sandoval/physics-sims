import { init, cleanup } from "./application.js";

await init();
window.addEventListener("beforeunload", cleanup, { once: true });
