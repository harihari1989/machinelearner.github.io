(() => {
    'use strict';
    const reader = document.getElementById('ie-book-reader');
    if (!reader) return;
    const bookUrl = new URL('assets/books/inference-engineering.pdf', document.baseURI);
    const vendorUrl = new URL('assets/vendor/pdfjs/', document.baseURI);
    const stage = reader.querySelector('.ie-pdf-stage');
    const pageHost = reader.querySelector('.ie-pdf-page');
    const canvas = reader.querySelector('canvas');
    const status = reader.querySelector('[data-book-status]');
    const loadButton = reader.querySelector('[data-book-load]');
    const pageInput = reader.querySelector('[data-book-page]');
    const pageCount = reader.querySelector('[data-book-count]');
    const previous = reader.querySelector('[data-book-previous]');
    const next = reader.querySelector('[data-book-next]');
    const zoom = reader.querySelector('[data-book-zoom]');
    const chapters = reader.querySelector('[data-book-chapter]');
    const pageText = reader.querySelector('[data-book-text]');
    let pdf = null;
    let loading = false;
    let wantedPage = 1;
    let renderedPage = 0;
    let version = 0;
    let running = false;
    let renderTask = null;
    let resizeTimer;

    function updateControls() {
        reader.querySelectorAll('[data-book-control]').forEach(control => { control.disabled = !pdf; });
        previous.disabled = !pdf || wantedPage <= 1;
        next.disabled = !pdf || wantedPage >= pdf.numPages;
        pageInput.value = wantedPage;
        if (pdf) pageInput.max = pdf.numPages;
    }

    // One canvas render at a time. A newer request invalidates and cancels old work.
    async function renderLatest() {
        if (running || !pdf || !reader.getBoundingClientRect().width) return;
        running = true;
        while (pdf && reader.getBoundingClientRect().width) {
            const ticket = version;
            const target = wantedPage;
            reader.setAttribute('aria-busy', 'true');
            status.textContent = `Rendering PDF page ${target} of ${pdf.numPages}…`;
            try {
                const page = await pdf.getPage(target);
                if (ticket !== version) continue;
                const original = page.getViewport({ scale: 1 });
                const stageStyle = getComputedStyle(stage);
                const inset = parseFloat(stageStyle.paddingLeft) + parseFloat(stageStyle.paddingRight);
                const scale = zoom.value === 'fit'
                    ? Math.min(1.75, Math.max(0.1, (stage.clientWidth - inset) / original.width))
                    : Number(zoom.value);
                const viewport = page.getViewport({ scale });
                const pixelRatio = Math.min(window.devicePixelRatio || 1, 2, Math.sqrt(16e6 / (viewport.width * viewport.height)));
                canvas.width = Math.floor(viewport.width * pixelRatio);
                canvas.height = Math.floor(viewport.height * pixelRatio);
                canvas.style.width = `${viewport.width}px`;
                canvas.style.height = `${viewport.height}px`;
                pageHost.style.width = `${viewport.width}px`;
                pageHost.hidden = false;
                canvas.setAttribute('aria-label', `Inference Engineering, PDF page ${target} of ${pdf.numPages}. Select Read page text below for an accessible text version.`);
                renderTask = page.render({
                    canvasContext: canvas.getContext('2d'),
                    viewport,
                    transform: pixelRatio === 1 ? null : [pixelRatio, 0, 0, pixelRatio, 0, 0]
                });
                await renderTask.promise;
                renderTask = null;
                if (ticket !== version) continue;
                const content = await page.getTextContent();
                if (ticket !== version) continue;
                pageText.textContent = content.items.map(item => item.str + (item.hasEOL ? '\n' : ' ')).join('')
                    || 'This page contains artwork or no extractable text. Use the visual preview, or open the PDF in your preferred reader.';
                renderedPage = target;
                reader.dataset.renderedPage = target;
                stage.scrollTo({ top: 0, left: 0, behavior: 'instant' });
                status.textContent = `PDF page ${target} of ${pdf.numPages}. ${target >= 5 ? `Printed page ${target - 2}.` : 'Front matter.'}`;
                reader.setAttribute('aria-busy', 'false');
            } catch (error) {
                renderTask = null;
                if (ticket !== version || error.name === 'RenderingCancelledException') continue;
                status.textContent = 'This page could not be previewed. Try another page, or use Open PDF / Download PDF below.';
                pageText.textContent = 'Page text is unavailable. Open or download the original PDF to read this page.';
                reader.setAttribute('aria-busy', 'false');
            }
            if (ticket === version) break;
        }
        running = false;
    }

    function requestPage(number = wantedPage) {
        if (!pdf) return;
        const numeric = Number(number);
        if (!Number.isInteger(numeric) || numeric < 1 || numeric > pdf.numPages) {
            pageInput.setCustomValidity(`Choose a whole PDF page from 1 to ${pdf.numPages}.`);
            pageInput.reportValidity();
            return;
        }
        pageInput.setCustomValidity('');
        wantedPage = numeric;
        pageText.textContent = 'Loading page text…';
        version++;
        renderTask?.cancel();
        updateControls();
        void renderLatest();
    }

    async function loadBook() {
        if (pdf || loading) return;
        loading = true;
        loadButton.disabled = true;
        reader.setAttribute('aria-busy', 'true');
        status.textContent = 'Loading the book preview…';
        try {
            const pdfjs = await import(new URL('pdf.min.mjs', vendorUrl).href);
            pdfjs.GlobalWorkerOptions.workerSrc = new URL('pdf.worker.min.mjs', vendorUrl).href;
            const task = pdfjs.getDocument({
                url: bookUrl.href,
                cMapUrl: new URL('cmaps/', vendorUrl).href,
                cMapPacked: true,
                standardFontDataUrl: new URL('standard_fonts/', vendorUrl).href,
                wasmUrl: new URL('wasm/', vendorUrl).href,
                isEvalSupported: false
            });
            task.onProgress = ({ loaded, total }) => {
                if (total > 0) status.textContent = `Loading the book: ${Math.min(100, Math.round(loaded / total * 100))}%.`;
            };
            pdf = await task.promise;
            pageCount.textContent = pdf.numPages;
            loadButton.hidden = true;
            stage.hidden = false;
            reader.querySelector('[data-book-page-text]').hidden = false;
            updateControls();
            requestPage(wantedPage);
        } catch {
            status.textContent = 'The preview could not load. Retry, or open/download the PDF below.';
            reader.setAttribute('aria-busy', 'false');
            loadButton.disabled = false;
            loadButton.textContent = 'Retry preview';
        } finally {
            loading = false;
        }
    }

    loadButton.addEventListener('click', loadBook);
    previous.addEventListener('click', () => requestPage(wantedPage - 1));
    next.addEventListener('click', () => requestPage(wantedPage + 1));
    reader.querySelector('form').addEventListener('submit', event => {
        event.preventDefault();
        requestPage(pageInput.value);
    });
    pageInput.addEventListener('input', () => pageInput.setCustomValidity(''));
    zoom.addEventListener('change', () => requestPage());
    chapters.addEventListener('change', () => {
        if (chapters.value) requestPage(Number(chapters.value));
    });
    stage.addEventListener('keydown', event => {
        if (!pdf || !['ArrowLeft', 'ArrowRight'].includes(event.key)) return;
        const target = wantedPage + (event.key === 'ArrowLeft' ? -1 : 1);
        if (target < 1 || target > pdf.numPages) return;
        event.preventDefault();
        requestPage(target);
    });
    if ('ResizeObserver' in window) {
        let previousWidth = 0;
        new ResizeObserver(() => {
            const width = stage.clientWidth;
            if (!width || width === previousWidth) return;
            previousWidth = width;
            if (pdf && zoom.value === 'fit') {
                clearTimeout(resizeTimer);
                resizeTimer = setTimeout(() => requestPage(), 120);
            }
        }).observe(stage);
    }
    document.addEventListener('mlmath:chapter-change', event => {
        if (event.detail.chapter === 'inference-engineering' && pdf && renderedPage !== wantedPage) requestPage();
    });
    if ('IntersectionObserver' in window) {
        const observer = new IntersectionObserver(entries => {
            if (entries.some(entry => entry.isIntersecting)) {
                observer.disconnect();
                void loadBook();
            }
        }, { rootMargin: '200px' });
        observer.observe(reader);
    }
    updateControls();
})();
