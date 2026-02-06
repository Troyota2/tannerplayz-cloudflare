console.log("Javascript is loaded!");

function clickMeBtnOnPressed()
{
  alert("Button was clicked successfully!");
  clickMeTxtEl.innerText = "Button was clicked successfully!";
  clickMeTxtEl.style.color = "green";
}

const clickMeBtnEl = document.getElementById("clickMeBtn");
const clickMeTxtEl = document.getElementById("clickMeTxt");

clickMeBtnEl.addEventListener("click", clickMeBtnOnPressed);
