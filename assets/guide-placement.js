"use strict";

// Only the two long-form guides have inventory here. Magnetic Core's
// embedded guide uses its own unit and consent controls in the game export.
(() => {
  const placements = {
    "/guides/ember-falls/": "3257824231",
    "/guides/magnetic-core/": "5660305495",
  };
  const slot = placements[location.pathname];
  const region = document.querySelector("article > aside[data-placement]");
  if (!slot || !region || !region.previousElementSibling || !region.nextElementSibling) return;

  if (new URLSearchParams(location.search).has("ads-preview")) {
    region.hidden = false;
    region.classList.add("preview");
    region.append("Preview only · No ad requested");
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
  ad.className = "adsbygoogle";
  ad.style.display = "block";
  Object.assign(ad.dataset, {
    adClient: client, adSlot: slot, adFormat: "horizontal", fullWidthResponsive: "true",
  });
  region.append(ad);
  region.hidden = false;
  let visible = false;
  let requested = false;

  function removeEmptySlot() {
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
