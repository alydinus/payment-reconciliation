import { createLang } from "../../shared/src/LangContext";
import { MESSAGES } from "./messages";

/** The operator page's language provider, hook and RU/EN switcher. */
export const { LangProvider, useLang, LangSwitcher } = createLang(MESSAGES);
