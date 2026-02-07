console.log("Javascript is loaded!");

//KEEP AT TOP!
document.documentElement.classList.add('no-transition');

//Theme Toggle
const themeToggleBtnEl = document.getElementById("themeToggleBtn");
const currentTheme = localStorage.getItem('theme');

//Check for saved user preference, if none, check system setting
if (currentTheme) {
    document.documentElement.setAttribute("data-theme", currentTheme);
} else if (window.matchMedia("(prefers-color-scheme: dark)").matches) {
    document.documentElement.setAttribute("data-theme", "dark");
}

//Listen for clicks to swap themes
themeToggleBtnEl.addEventListener('click', () => {
    let theme = document.documentElement.getAttribute("data-theme");
    let newTheme = (theme === "dark") ? "light" : "dark";
    
    document.documentElement.setAttribute("data-theme", newTheme);
    localStorage.setItem("theme", newTheme); // Save it for next time
});

//KEEP AT BOTTOM!
setTimeout(() => {
  document.documentElement.classList.remove('no-transition');
}, 100);
