// Blog: start a room straight from a post (same flow as the homepage's "Start a room").
(() => {
    function track(event, params) {
        try { window.gtag?.("event", event, { ...params, transport_type: "beacon" }); } catch { }
    }
    function roomId() {
        if (crypto?.randomUUID) return crypto.randomUUID().replace(/-/g, "").slice(0, 12);
        return Math.random().toString(36).substring(2, 14);
    }
    function looksLikeVideoLink(s) {
        return /^(https?:\/\/)?([\w-]+\.)+[a-z]{2,}\/\S*$/i.test(s) || /^[\w-]{11}$/.test(s);
    }
    function start(video, from) {
        const id = roomId();
        try { sessionStorage.setItem("2gw_created", id); } catch { }
        // No "source" parameter: GA4 reads that name as the campaign source, so the visit would lose where it came from.
        track("room_created", { with_video: !!video, blog_cta: from, page_path: location.pathname });
        location.href = "/room/" + id + (video ? "?v=" + encodeURIComponent(video) : "");
    }

    document.querySelectorAll("[data-start-room]").forEach(a => a.addEventListener("click", e => {
        e.preventDefault();
        start("", a.closest(".nav") ? "nav" : "side");
    }));

    document.querySelectorAll("[data-start-form]").forEach(form => {
        const input = form.querySelector("input");
        const err = form.querySelector(".err");
        input.addEventListener("input", () => { err.textContent = ""; input.removeAttribute("aria-invalid"); });
        form.addEventListener("submit", e => {
            e.preventDefault();
            const video = input.value.trim();
            if (video && !looksLikeVideoLink(video)) {
                err.textContent = form.dataset.badLink;
                input.setAttribute("aria-invalid", "true");
                input.focus();
                return;
            }
            start(video, "form");
        });
    });
})();
