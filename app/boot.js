/* Runs before anything is drawn, so the page never flashes in the wrong colours or language. */
(function () {
  var root = document.documentElement;
  try {
    var theme = JSON.parse(localStorage.getItem("bloom2.theme")), lang = JSON.parse(localStorage.getItem("bloom2.lang"));
    root.dataset.theme = theme === "light" ? "light" : "dark";
    root.lang = lang === "hi" ? "hi" : "en";
  } catch (e) { root.dataset.theme = "dark"; }
  var bar = document.querySelector('meta[name="theme-color"]');
  if (bar) bar.content = root.dataset.theme === "light" ? "#ffffff" : "#12142b";
})();
