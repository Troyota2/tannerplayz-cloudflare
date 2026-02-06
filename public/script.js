console.log("Javascript is loaded!");

function clickMeBtnOnPressed()
{
  alert("The \"click me\" button was pressed!");
}

const clickMeBtnEl = document.getElementById("clickMeBtn");

clickMeBtnEl.addEventListener("click", clickMeBtmOnPressed);
