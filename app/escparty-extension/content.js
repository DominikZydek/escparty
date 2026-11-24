window.addEventListener("message", (event) => {
  if (event.source !== window || !event.data) return;

  if (event.data.type === "CHECK_EXTENSION_PING") {
    window.postMessage({ type: "CHECK_EXTENSION_PONG" }, "*");
    return;
  }

  if (event.data.type === "FETCH_LASTFM_IMAGES") {
    const requestId = event.data.requestId;
    chrome.runtime.sendMessage(
      { action: "fetchImages", artist: event.data.artist },
      (response) => {
        if (chrome.runtime.lastError || !response) {
          window.postMessage(
            {
              type: "FETCH_LASTFM_IMAGES_RESULT",
              requestId,
              artist: event.data.artist,
              images: ["/fallback-postcard.png"],
              success: false,
            },
            "*",
          );
          return;
        }

        window.postMessage(
          {
            type: "FETCH_LASTFM_IMAGES_RESULT",
            requestId,
            artist: event.data.artist,
            images: response.images ?? ["/fallback-postcard.png"],
            success: Boolean(response.success),
          },
          "*",
        );
      },
    );
  }
});