/* Repo.io docs: theme switch, mobile menu, sidebar filter, copy buttons, active heading in "On this page". */
(function () {
  var root = document.documentElement;
  var themeBtn = document.querySelector(".theme");
  if (themeBtn) {
    themeBtn.addEventListener("click", function () {
      var dark = root.dataset.theme ? root.dataset.theme === "dark" : matchMedia("(prefers-color-scheme: dark)").matches;
      root.dataset.theme = dark ? "light" : "dark";
      try { localStorage.setItem("repoio-docs-theme", root.dataset.theme); } catch (e) { /* storage may be blocked */ }
    });
  }
  var menu = document.querySelector(".menu"), side = document.getElementById("side");
  if (menu && side) {
    menu.addEventListener("click", function () {
      var open = side.classList.toggle("open");
      menu.setAttribute("aria-expanded", open ? "true" : "false");
    });
  }
  var search = document.querySelector(".search");
  if (search) {
    search.addEventListener("input", function () {
      var q = search.value.trim().toLowerCase();
      document.querySelectorAll(".side li").forEach(function (li) {
        li.classList.toggle("hide", !!q && li.textContent.toLowerCase().indexOf(q) < 0);
      });
      // While filtering, open every section that has a match and hide the rest; when cleared, only the current section stays open.
      document.querySelectorAll(".side details.grp").forEach(function (d) {
        var hit = d.querySelectorAll("li:not(.hide)").length > 0;
        if (q) { d.open = hit; d.classList.toggle("hide", !hit); }
        else { d.classList.remove("hide"); d.open = !!d.querySelector("a.current"); }
      });
    });
  }
  document.querySelectorAll("pre").forEach(function (pre) {
    var b = document.createElement("button");
    b.className = "copy"; b.type = "button"; b.textContent = "Copy";
    b.addEventListener("click", function () {
      var code = pre.querySelector("code");
      navigator.clipboard && navigator.clipboard.writeText((code || pre).innerText).then(function () {
        b.textContent = "Copied"; setTimeout(function () { b.textContent = "Copy"; }, 1400);
      });
    });
    pre.appendChild(b);
  });
  var links = Array.prototype.slice.call(document.querySelectorAll(".toc a"));
  if (links.length && "IntersectionObserver" in window) {
    var byId = {};
    links.forEach(function (a) { byId[a.getAttribute("href").slice(1)] = a; });
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (e) {
        if (e.isIntersecting && byId[e.target.id]) {
          links.forEach(function (a) { a.classList.remove("on"); });
          byId[e.target.id].classList.add("on");
        }
      });
    }, { rootMargin: "-70px 0px -70% 0px" });
    Object.keys(byId).forEach(function (id) { var h = document.getElementById(id); if (h) { io.observe(h); } });
  }
  // Image viewer: click any figure image to open it full size.
  var imgs = document.querySelectorAll("figure img");
  if (imgs.length) {
    var box = document.createElement("div");
    box.className = "lightbox";
    box.setAttribute("role", "dialog");
    box.setAttribute("aria-modal", "true");
    box.setAttribute("aria-label", "Image viewer");
    box.hidden = true;
    box.innerHTML = '<button class="lb-close" type="button" aria-label="Close">&times;</button><img alt=""><p class="lb-cap"></p>';
    document.body.appendChild(box);
    var big = box.querySelector("img"), cap = box.querySelector(".lb-cap"), closeBtn = box.querySelector(".lb-close"), last = null;
    function close() { box.hidden = true; big.removeAttribute("src"); document.documentElement.classList.remove("lb-open"); if (last) { last.focus(); } }
    function open(img) {
      last = img;
      big.src = img.currentSrc || img.src;
      big.alt = img.alt;
      var fc = img.closest("figure") && img.closest("figure").querySelector("figcaption");
      cap.textContent = fc ? fc.textContent : "";
      cap.hidden = !cap.textContent;
      box.hidden = false;
      document.documentElement.classList.add("lb-open");
      closeBtn.focus();
    }
    Array.prototype.forEach.call(imgs, function (img) {
      img.classList.add("zoomable");
      img.tabIndex = 0;
      img.setAttribute("role", "button");
      img.setAttribute("aria-label", "Open image: " + (img.alt || "image"));
      img.addEventListener("click", function () { open(img); });
      img.addEventListener("keydown", function (e) { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); open(img); } });
    });
    box.addEventListener("click", function (e) { if (e.target !== big) { close(); } });
    big.addEventListener("click", function () { big.classList.toggle("full"); });
    document.addEventListener("keydown", function (e) { if (!box.hidden && e.key === "Escape") { close(); } });
  }
})();
