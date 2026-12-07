(function (root) {
    'use strict';
    // Pure calculations are shared by the browser labs and numerical regression tests.
    const math = {
        latency({ network, queue, prefill, tokens, itl }) {
            const ttft = network + queue + prefill;
            const decode = Math.max(0, tokens - 1) * itl;
            return { ttft, decode, total: ttft + decode, tps: 1000 / itl };
        },
        memory({ parameters, weightBits, layers, heads, dimension, tokens, sequences, kvBits, reserve, capacity }) {
            const gib = 2 ** 30;
            const weights = parameters * 1e9 * weightBits / 8 / gib;
            const kv = 2 * layers * heads * dimension * tokens * sequences * kvBits / 8 / gib;
            const total = weights + kv + reserve;
            return { weights, kv, total, remaining: capacity - total };
        },
        roofline({ compute, bandwidth, intensity }) {
            const ridge = compute / bandwidth;
            return { ridge, attainable: Math.min(compute, bandwidth * intensity), bound: intensity < ridge ? 'Memory bandwidth' : 'Compute' };
        },
        speculation({ acceptance, drafts, baseline, draftTime, verifyTime }) {
            let committed = 1;
            for (let i = 1; i <= drafts; i++) committed += acceptance ** i;
            return { committed, speedup: committed * baseline / (drafts * draftTime + verifyTime) };
        }
    };
    if (typeof module !== 'undefined' && module.exports) module.exports = math;
    if (typeof document === 'undefined') return;

    const course = root.InferenceCourse;
    const host = document.getElementById('ie-lessons');
    if (!course || !host) return;
    const lessons = course.flatMap(section => section.lessons);
    host.innerHTML = course.map(section => `
        <section class="ie-topic" id="${section.id}" aria-labelledby="${section.id}-title">
            <span class="ie-source-label">${section.source}</span>
            <h2 id="${section.id}-title">${section.title}</h2>
            <p class="ie-topic-intro">${section.intro}</p>
            ${section.lessons.map(lesson => `<article class="ie-lesson" id="${lesson.id}">
                <h3 id="${lesson.id}-title">${lesson.title}</h3>
                <p>${lesson.lead}</p>
                <details><summary>Explore the mechanics and worked reasoning</summary>
                    <div class="ie-lesson-body">${lesson.body}</div>
                    <button class="ie-understood" type="button" data-ie-understood="${lesson.id}" aria-pressed="false" aria-label="Mark understood: ${lesson.title}">Mark as understood</button>
                </details>
            </article>`).join('')}
        </section>`).join('');
    document.getElementById('ie-toc').innerHTML = course.map(section => `<a href="#${section.id}">${section.title}</a>`).join('') +
        '<a href="#ie-labs">Interactive labs</a><a href="#ie-checkpoint">Check your understanding</a><a href="#ie-book">Read the book</a><a href="#ie-resources">Sources & further study</a>';
    document.getElementById('ie-lesson-count').textContent = `${lessons.length} deep dives`;

    const storageKey = 'machinelearner-inference-progress-v1';
    const knownIds = new Set(lessons.map(lesson => lesson.id));
    let understood = new Set();
    try {
        const saved = JSON.parse(localStorage.getItem(storageKey) || '[]');
        if (Array.isArray(saved)) understood = new Set(saved.filter(id => knownIds.has(id)));
    } catch { /* Reading and labs work when storage is unavailable. */ }
    function updateProgress() {
        document.getElementById('ie-progress-meter').max = lessons.length;
        document.getElementById('ie-progress-meter').value = understood.size;
        document.getElementById('ie-progress-text').textContent = `${understood.size} of ${lessons.length} understood`;
        host.querySelectorAll('[data-ie-understood]').forEach(button => {
            const done = understood.has(button.dataset.ieUnderstood);
            button.setAttribute('aria-pressed', String(done));
            button.textContent = done ? 'Understood · click to undo' : 'Mark as understood';
        });
    }
    host.addEventListener('click', event => {
        const button = event.target.closest('[data-ie-understood]');
        if (!button) return;
        const id = button.dataset.ieUnderstood;
        understood.has(id) ? understood.delete(id) : understood.add(id);
        updateProgress();
        try { localStorage.setItem(storageKey, JSON.stringify([...understood])); }
        catch { document.getElementById('ie-storage-note').textContent = 'Progress lasts for this visit; browser storage is unavailable.'; }
    });
    updateProgress();

    // Expand deep-linked lessons before the site's existing navigation scrolls to them.
    function revealLesson(hash) {
        let id;
        try { id = decodeURIComponent(hash.replace(/^#/, '')); } catch { return; }
        const target = document.getElementById(id);
        const lesson = target?.closest('.ie-lesson');
        if (lesson) lesson.querySelector('details').open = true;
    }
    document.addEventListener('click', event => {
        const link = event.target.closest('a[href^="#ie-"]');
        if (link) revealLesson(link.hash);
    }, true);
    window.addEventListener('hashchange', () => revealLesson(location.hash));
    window.addEventListener('popstate', () => revealLesson(location.hash));
    revealLesson(location.hash);

    const f = (number, digits = 1) => number.toLocaleString(undefined, { maximumFractionDigits: digits, minimumFractionDigits: digits });
    const controls = scope => Object.fromEntries([...scope.querySelectorAll('[data-ie-input]')].map(input => [input.dataset.ieInput, Number(input.value)]));
    function bindLab(id, update) {
        const scope = document.getElementById(id);
        if (!scope) return;
        function render() {
            scope.querySelectorAll('input[type="range"]').forEach(input => {
                const output = scope.querySelector(`[data-ie-value="${input.dataset.ieInput}"]`);
                if (output) output.textContent = Number(input.value).toLocaleString();
            });
            update(scope, controls(scope));
        }
        scope.addEventListener('input', render);
        scope.addEventListener('change', render);
        scope.querySelector('[data-ie-reset]')?.addEventListener('click', () => {
            scope.querySelectorAll('[data-ie-input]').forEach(input => { input.value = input.dataset.ieDefault; });
            render();
        });
        render();
    }
    const text = (scope, name, value) => { scope.querySelector(`[data-ie-result="${name}"]`).textContent = value; };
    bindLab('ie-latency-lab', (scope, values) => {
        const result = math.latency(values);
        text(scope, 'ttft', `${f(result.ttft, 0)} ms`);
        text(scope, 'complete', `${f(result.total / 1000, 2)} s`);
        text(scope, 'rate', `${f(result.tps, 0)} tok/s`);
        ['network', 'queue', 'prefill', 'decode'].forEach(key => {
            const value = key === 'decode' ? result.decode : values[key];
            scope.querySelector(`[data-ie-bar="${key}"]`).style.width = `${value / result.total * 100}%`;
        });
        const biggest = Object.entries({ network: values.network, queue: values.queue, prefill: values.prefill, decode: result.decode }).sort((a,b) => b[1] - a[1])[0];
        text(scope, 'latency-insight', `${biggest[0][0].toUpperCase() + biggest[0].slice(1)} contributes the most completion time (${f(biggest[1] / result.total * 100, 0)}%). The first token is already included in TTFT, so ${values.tokens - 1} inter-token gaps remain.`);
    });
    bindLab('ie-memory-lab', (scope, values) => {
        const result = math.memory(values);
        text(scope, 'weights', `${f(result.weights, 2)} GiB`);
        text(scope, 'kv', `${f(result.kv, 2)} GiB`);
        text(scope, 'memory-total', `${f(result.total, 2)} GiB`);
        const max = Math.max(values.capacity, result.total);
        [['weights', result.weights], ['kv', result.kv], ['reserve', values.reserve]].forEach(([key, value]) => {
            scope.querySelector(`[data-ie-memory="${key}"]`).style.width = `${value / max * 100}%`;
        });
        const status = scope.querySelector('[data-ie-result="memory-status"]');
        status.textContent = result.remaining >= 0
            ? `${f(result.remaining, 2)} GiB remains within the selected ${values.capacity} GiB budget. This is an estimate; validate real engine allocations and quantization metadata.`
            : `Over the ${values.capacity} GiB budget by ${f(-result.remaining, 2)} GiB. Reduce cached tokens or active sequences, use a compatible lower precision, or change the hardware layout.`;
        status.classList.toggle('ie-warning', result.remaining < 0);
    });
    bindLab('ie-roofline-lab', (scope, values) => {
        const result = math.roofline(values);
        text(scope, 'bound', result.bound);
        text(scope, 'ridge', `${f(result.ridge, 0)} FLOP/B`);
        text(scope, 'attainable', `${f(result.attainable, 0)} TFLOP/s`);
        const x = intensity => 65 + Math.log10(intensity) / 3 * 510;
        const y = performance => 245 - Math.min(1, performance / 1200) * 200;
        const knee = Math.min(result.ridge, 1000);
        scope.querySelector('[data-ie-roof]').setAttribute('d', `M ${x(1)} ${y(Math.min(values.compute, values.bandwidth))} L ${x(knee)} ${y(Math.min(values.compute, values.bandwidth * knee))} L ${x(1000)} ${y(Math.min(values.compute, values.bandwidth * 1000))}`);
        scope.querySelector('[data-ie-roof-point]').setAttribute('cx', x(values.intensity));
        scope.querySelector('[data-ie-roof-point]').setAttribute('cy', y(result.attainable));
        scope.querySelector('[data-ie-chart-description]').textContent = `Ideal roofline. At ${values.intensity} FLOP per byte, attainable performance is ${f(result.attainable, 0)} TFLOP per second, limited by ${result.bound.toLowerCase()}.`;
    });
    bindLab('ie-speculation-lab', (scope, values) => {
        const result = math.speculation({ ...values, acceptance: values.acceptance / 100 });
        text(scope, 'committed', f(result.committed, 2));
        text(scope, 'speedup', `${f(result.speedup, 2)}×`);
        text(scope, 'round-time', `${f(values.drafts * values.draftTime + values.verifyTime, 0)} ms`);
        text(scope, 'spec-insight', result.speedup > 1
            ? 'This idealized workload benefits from speculation. Try a longer draft: extra acceptance eventually stops paying for the extra draft time.'
            : 'This configuration is slower than ordinary decoding. Low acceptance or high draft/verification cost can outweigh the saved target passes.');
        scope.querySelector('[data-ie-drafts]').innerHTML = Array.from({ length: values.drafts }, (_, i) => `<span title="Probability the accepted prefix reaches position ${i + 1}: ${f((values.acceptance / 100) ** (i + 1) * 100, 1)}%">${f((values.acceptance / 100) ** (i + 1) * 100, 0)}%</span>`).join('') + '<span class="ie-bonus" title="One correction or bonus token per round in this idealized model">+1</span>';
    });

    const questions = [
        { question: 'GPU execution is fast, but P99 first-token latency climbs as traffic increases. What should you inspect first?', options: ['Queue wait, admission limits, and available serving capacity', 'The spelling of generated tokens', 'Only the model’s parameter count'], answer: 0, why: 'End-to-end TTFT includes time outside the GPU. Queue growth under load suggests a capacity or scheduling limit; inspect traces before selecting a fix.', lesson: 'ie-benchmarking' },
        { question: 'What does an identical-prefix KV cache hit primarily avoid?', options: ['All future decoding work', 'Repeated prefill computation for the reusable prefix', 'Every network transfer'], answer: 1, why: 'Prefix reuse skips processing the repeated prompt region. New output tokens still need generation and attention over the relevant state.', lesson: 'ie-prefix-cache' },
        { question: 'A MoE model activates only a subset of experts per token. Which parameter count should guide raw resident weight storage?', options: ['Only active parameters per token', 'Only the router’s parameters', 'All parameters retained on the devices'], answer: 2, why: 'Inactive experts still need storage unless an explicit offloading design moves them. Active parameters describe computation better than total resident memory.', lesson: 'ie-moe' },
        { question: 'Why can a 4-bit weight format fail to deliver a 4× speedup over 16-bit weights?', options: ['Conversion, metadata, unsupported kernels, and other bottlenecks still cost time', 'Weights never consume memory bandwidth', 'Precision has no relationship to storage'], answer: 0, why: 'Raw storage ratios do not describe the entire request path. Measure the real kernels, KV traffic, quality, and end-to-end timing.', lesson: 'ie-quantization' },
        { question: 'What must exact speculative sampling preserve?', options: ['The same sentence under every random seed', 'The target sampling distribution within numerical assumptions', 'Every token proposed by the drafter'], answer: 1, why: 'Correct acceptance and residual sampling preserve the target distribution. A proposed continuation may be rejected, and identical seeded text is not the guarantee.', lesson: 'ie-speculation' },
        { question: 'Before separating prefill and decode, which added cost must you measure?', options: ['The cost of gradients for every inference request', 'An unavoidable retraining of the tokenizer', 'KV transfer, handoff latency, and independently provisioned capacity'], answer: 2, why: 'Disaggregation can reduce interference, but transporting state and running separate pools can add latency and idle resources.', lesson: 'ie-disaggregation' }
    ];
    const form = document.getElementById('ie-quiz-form');
    form.innerHTML = questions.map((q, i) => `<fieldset><legend>${q.question}</legend>${q.options.map((option, j) => `<label class="ie-answer"><input type="radio" name="ie-question-${i}" value="${j}" required><span>${option}</span></label>`).join('')}<div class="ie-feedback" id="ie-feedback-${i}" hidden></div></fieldset>`).join('') + '<button class="ie-button" type="submit">Check my answers</button><p id="ie-quiz-score" role="status"></p>';
    form.addEventListener('submit', event => {
        event.preventDefault();
        let score = 0;
        questions.forEach((q, i) => {
            const chosen = form.querySelector(`input[name="ie-question-${i}"]:checked`);
            const correct = chosen && Number(chosen.value) === q.answer;
            if (correct) score++;
            const feedback = document.getElementById(`ie-feedback-${i}`);
            feedback.hidden = false;
            feedback.innerHTML = `<strong>${correct ? 'Correct.' : 'Revisit this idea.'}</strong> ${q.why} <a href="#${q.lesson}">Review the lesson</a>.`;
        });
        document.getElementById('ie-quiz-score').textContent = `${score} of ${questions.length} correct. ${score === questions.length ? 'Now explain the tradeoffs in your own workload.' : 'Use the feedback to revisit the mechanisms, then try again.'}`;
    });

    // The sidebar reflects reading position; existing chapter controls remain authoritative.
    if ('IntersectionObserver' in window) {
        const visible = new Set();
        const links = [...document.querySelectorAll('#ie-toc a')];
        const observer = new IntersectionObserver(entries => {
            entries.forEach(entry => entry.isIntersecting ? visible.add(entry.target.id) : visible.delete(entry.target.id));
            const active = links.find(link => visible.has(link.hash.slice(1)));
            links.forEach(link => active === link ? link.setAttribute('aria-current', 'location') : link.removeAttribute('aria-current'));
        }, { rootMargin: '-120px 0px -45% 0px' });
        links.forEach(link => { const target = document.getElementById(link.hash.slice(1)); if (target) observer.observe(target); });
    }
})(typeof window !== 'undefined' ? window : globalThis);
