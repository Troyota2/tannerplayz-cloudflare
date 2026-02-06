console.log("Javascript is loaded!");

//index.html
function clickMeBtnOnPressed()
{
  alert("Button was clicked successfully!");
  clickMeTxtEl.innerText = "Button was clicked successfully!";
  clickMeTxtEl.style.color = "green";
}

function linksBtnOnPressed()
{
  window.location.href = "links.html";
}

const clickMeBtnEl = document.getElementById("clickMeBtn");
const clickMeTxtEl = document.getElementById("clickMeTxt");

const linksBtnEl = document.getElementById("linksBtn");

if (clickMeBtnEl)
{
  clickMeBtnEl.addEventListener("click", clickMeBtnOnPressed);
}

if (linksBtnEl)
{
  linksBtnEl.addEventListener("click", linksBtnOnPressed);
}

//links.html
function tetrisBtnOnPressed()
{
  alert("Taking you to the Tetris page!");
  window.location.href = "https://codehs.com/sandbox/id/tetris-oNv7RF/run";
}

function twentyOneBtnOnPressed()
{
  alert"Taking you to the Twenty One page!");
  window.location.href = "https://codehs.com/sandbox/id/21-WKxMXu/run";
}

const tetrisBtnEl = document.getElementById("tetrisBtnEl");
const twentyOneBtnEl = document.getElementById("twentyOneBtn");

if (tetrisBtnEl)
{
  tetrisBtnEl.addEventListener("click", tetrisBtnElOnPressed);
}

if (twentyOneBtnEl)
{
  twentyOneBtnEl.addEventListener("click", twentyOneBtnElOnPressed);
}
