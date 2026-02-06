console.log("Javascript is loaded!");

//index.html
function clickMeBtnOnPressed()
{
  alert("Button was clicked successfully!");
  clickMeTxtEl.innerText = "Button was clicked successfully!";
  clickMeTxtEl.style.color = "green";
}

const clickMeBtnEl = document.getElementById("clickMeBtn");
const clickMeTxtEl = document.getElementById("clickMeTxt");

if (clickMeBtnEl)
{
  clickMeBtnEl.addEventListener("click", clickMeBtnOnPressed);
}

//links.html
function tetrisBtnOnPressed()
{
  alert("Tetris button was pressed!");
}

function twentyOneBtnOnPressed()
{
  alert("Twenty One button was pressed!");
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
