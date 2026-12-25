/**
 * Inputs on the sign-in pages. The sign-in card is white in light and dark mode, so the colours are fixed
 * here: dark text, a grey placeholder and a clear border on white, never the theme's dark-mode input colours
 * (light text on a see-through background, which could not be read on the white card).
 */
export const AUTH_INPUT =
  "h-12 rounded-xl border-[#0f3d34]/30 bg-white text-base text-[#17211e] caret-[#0f5c4d] placeholder:text-[#6b7773] shadow-[inset_0_2px_0_rgba(15,61,52,0.08)] focus-visible:border-[#0f5c4d] focus-visible:ring-[#0f5c4d]/30 dark:border-[#0f3d34]/30 dark:bg-white dark:text-[#17211e] dark:placeholder:text-[#6b7773] [&:-webkit-autofill]:[-webkit-text-fill-color:#17211e] [&:-webkit-autofill]:shadow-[inset_0_0_0_1000px_#ffffff]";

/** Labels on the white sign-in card. */
export const AUTH_LABEL = "text-[#17211e] dark:text-[#17211e]";
