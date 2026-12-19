"use strict";

// One placement per page. Magnetic Core has its own offline-aware web export.
(() => {
  const placements = {
    "/grainshift/": "2380633511",
    "/guides/ember-falls/": "3257824231",
    "/guides/magnetic-core/": "5660305495",
  };
  const slot = placements[location.pathname];
  const game = location.pathname === "/grainshift/";
  const region = document.querySelector("article > aside[data-placement]");
  if (!slot || !region || !region.previousElementSibling || !region.nextElementSibling) return;
  if (game && !document.querySelector("#play-area #game")) return;

  if (new URLSearchParams(location.search).has("ads-preview")) {
    region.hidden = false;
    region.classList.add("preview");
    const sample = document.createElement("div");
    if (game) sample.className = "game-display";
    sample.textContent = "Preview only · No ad requested";
    region.append(sample);
    return;
  }
  if (location.origin !== "https://pixigo.ai" || self !== top || !navigator.onLine) return;

  const client = document.querySelector('meta[name="google-adsense-account"]').content;
  const privacy = document.querySelector("#ad-choices");
  const message = document.querySelector("#privacy-status");
  let library;
  function loadLibrary() {
    if (library) return library;
    library = new Promise((resolve, reject) => {
      (window.adsbygoogle ||= []).requestNonPersonalizedAds = 1;
      const script = document.createElement("script");
      script.async = true;
      script.crossOrigin = "anonymous";
      script.dataset.privacyTreatments = "disablePersonalization";
      script.src = "https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=" + client;
      script.onload = resolve;
      script.onerror = reject;
      document.head.append(script);
    });
    return library;
  }

  privacy.hidden = false;
  privacy.addEventListener("click", async () => {
    message.textContent = "";
    try {
      await loadLibrary();
      const fc = window.googlefc;
      if (fc?.showRevocationMessage) {
        fc.callbackQueue.push(() => fc.showRevocationMessage());
        return;
      }
    } catch { /* The reader may block third-party scripts. */ }
    message.textContent = "Google’s privacy controls are unavailable. See Web privacy for your options.";
  });

  if (!("IntersectionObserver" in window)) return;
  const ad = document.createElement("ins");
  ad.className = game ? "adsbygoogle game-display" : "adsbygoogle";
  ad.style.display = "block";
  Object.assign(ad.dataset, { adClient: client, adSlot: slot });
  if (!game) Object.assign(ad.dataset, { adFormat: "horizontal", fullWidthResponsive: "true" });
  region.append(ad);
  region.hidden = false;
  let visible = false;
  let requested = false;

  function removeEmptySlot() {
    // Reclaiming the side column changes the mapping from screen to grid.
    // Keep the board still until an in-progress stroke has ended.
    const canvas = game && document.querySelector("#game:active, #worldCanvas:active");
    if (canvas) {
      const area = canvas.closest("#play-area");
      const hold = new AbortController();
      area.classList.add("hold-width");
      const release = () => {
        area.classList.remove("hold-width");
        hold.abort();
      };
      for (const type of ["pointerup", "pointercancel", "lostpointercapture", "blur"]) {
        window.addEventListener(type, release, { signal: hold.signal });
      }
    }
    region.hidden = true;
    observer.disconnect();
    status.disconnect();
  }
  const status = new MutationObserver(() => {
    if (ad.dataset.adStatus === "unfilled") removeEmptySlot();
  });
  status.observe(ad, { attributes: true, attributeFilter: ["data-ad-status"] });

  // Re-check visibility after the async load. Reading back and forth,
  // changing examples and resizing should never refresh an impression.
  const observer = new IntersectionObserver(async ([entry]) => {
    visible = entry.isIntersecting;
    if (!visible || !navigator.onLine || !ad.clientWidth) return;
    try {
      await loadLibrary();
      if (requested || !visible || !navigator.onLine || !ad.clientWidth) return;
      requested = true;
      observer.disconnect();
      window.adsbygoogle.push({});
    } catch {
      removeEmptySlot();
    }
  });
  observer.observe(region);
})();
