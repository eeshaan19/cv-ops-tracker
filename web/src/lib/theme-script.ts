// Runs before the page paints so dark mode never flashes light. Kept out of the client
// module so the server can put it in the HTML as text.
export const THEME_KEY = "cvops-theme";
export const THEME_INIT_SCRIPT = `(function(){try{var p=localStorage.getItem("${THEME_KEY}")||"system";var d=p==="dark"||(p==="system"&&matchMedia("(prefers-color-scheme: dark)").matches);var e=document.documentElement;e.classList.toggle("dark",d);e.style.colorScheme=d?"dark":"light";}catch(_){}})();`;
