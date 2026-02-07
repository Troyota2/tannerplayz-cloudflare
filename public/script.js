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

//index.html
function gamesBtnOnPressed()
{
  window.location.href = "games.html";
}

const gamesBtnEl = document.getElementById("gamesBtn");

if (gamesBtnEl)
{
  gamesBtnEl.addEventListener("click", gamesBtnOnPressed);
}

//links.html
function tetrisBtnOnPressed()
{
  alert("Taking you to the Tetris page!");
  window.location.href = "https://codehs.com/sandbox/id/tetris-oNv7RF/run";
}

function twentyOneBtnOnPressed()
{
  alert("Taking you to the Twenty One page!");
  window.location.href = "https://codehs.com/sandbox/id/21-WKxMXu/run";
}

const tetrisBtnEl = document.getElementById("tetrisBtn");
const twentyOneBtnEl = document.getElementById("twentyOneBtn");

if (tetrisBtnEl)
{
  tetrisBtnEl.addEventListener("click", tetrisBtnOnPressed);
}

if (twentyOneBtnEl)
{
  twentyOneBtnEl.addEventListener("click", twentyOneBtnOnPressed);
}

//KEEP AT BOTTOM!
setTimeout(() => {
  document.documentElement.classList.remove('no-transition');
}, 100);
