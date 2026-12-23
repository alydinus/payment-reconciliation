import { createLang } from "../../shared/src/LangContext";
import { en, ru } from "./messages";

export const { LangProvider, useLang, LangSwitcher } = createLang({ ru, en });
