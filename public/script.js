console.log("Javascript is loaded!");

//index.html
function clickMeBtnOnPressed()
{
  alert("Button was clicked successfully!");
  clickMeTxtEl.innerText = "Button was clicked successfully!";
  clickMeTxtEl.style.color = "green";
}

function gamesBtnOnPressed()
{
  window.location.href = "games.html";
}

const clickMeBtnEl = document.getElementById("clickMeBtn");
const clickMeTxtEl = document.getElementById("clickMeTxt");

const gamesBtnEl = document.getElementById("gamesBtn");

if (clickMeBtnEl)
{
  clickMeBtnEl.addEventListener("click", clickMeBtnOnPressed);
}

if (gamesBtnEl)
{
  linksBtnEl.addEventListener("click", gamesBtnOnPressed);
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
