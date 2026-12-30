document.addEventListener("DOMContentLoaded", async () => {
  const status = document.getElementById("search-status");
  const scope = chrome.extension.inIncognitoContext ? "private" : "regular";
  document.documentElement.dataset.theme = scope;
  try {
    const record = await TissueBOXImageSearch.consume(location.hash.slice(1), scope);
    history.replaceState(null, "", location.pathname);
    const form = TissueBOXImageSearch.makeUploadForm(record);
    const image = document.getElementById("search-preview");
    image.src = record.image; image.hidden = false;
    document.getElementById("save-preview").href = record.image;
    document.getElementById("search-fallback").hidden = false;
    status.textContent = "Sending this cover to Google Lens…";
    document.body.append(form);
    form.submit();
  } catch (error) {
    document.querySelector("h1").textContent = "Image search";
    status.textContent = error.message || "The cover could not be opened. Please try again from its card.";
  }
});
