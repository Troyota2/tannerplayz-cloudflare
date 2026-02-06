console.log("Javascript is loaded!");

function clickMeBtnOnPressed()
{
  clickMeTxtEl.innerText = "Button was clicked successfully!";
  clickMeTxtEl.style.color = "green";
}

const clickMeBtnEl = document.getElementById("clickMeBtn");
const clickMeTxtEl = document.getElementByID("clickMeTxt");

clickMeBtnEl.addEventListener("click", clickMeBtmOnPressed);
