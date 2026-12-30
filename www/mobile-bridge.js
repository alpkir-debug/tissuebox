/* TissueBOX Mobile UI Bridge */
document.addEventListener("DOMContentLoaded", () => {
  const bar = document.createElement("div");
  bar.className = "tb-mobile-bar";
  const isPrivate = globalThis.TissueBOXMobile && globalThis.TissueBOXMobile.isPrivateMode();

  const title = document.createElement("div");
  title.className = "tb-mobile-title";
  const dot = document.createElement("span");
  dot.className = "tb-mode-dot";
  const label = document.createElement("span");
  label.textContent = isPrivate ? "TissueBOX • Gizli Kütüphane" : "TissueBOX • Normal";
  title.appendChild(dot);
  title.appendChild(label);

  const toggleBtn = document.createElement("button");
  toggleBtn.type = "button";
  toggleBtn.className = "tb-mode-toggle";
  toggleBtn.textContent = isPrivate ? "Normale Geç" : "Gizliye Geç";
  toggleBtn.addEventListener("click", () => {
    if (globalThis.TissueBOXMobile) {
      globalThis.TissueBOXMobile.toggleLibraryMode();
    }
  });

  bar.appendChild(title);
  bar.appendChild(toggleBtn);
  document.body.prepend(bar);
});
