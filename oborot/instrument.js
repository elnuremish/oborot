const $ = id => document.getElementById(id);
const clamp = (v, l = 0, h = 1) => Math.min(h, Math.max(l, v));
const midi = n => 440 * 2 ** ((n - 69) / 12);
class LiftSound {
    constructor(context, volume) {
        this.ctx = context;
        this.master = this.gain(volume ** 1.6 * .9);
        this.motorBus = this.gain(1);
        this.bellBus = this.gain(1);
        const safety = context.createDynamicsCompressor();
        safety.threshold.value = -17;
        safety.knee.value = 12;
        safety.ratio.value = 4;
        safety.attack.value = .012;
        safety.release.value = .22;
        this.motorBus.connect(this.master);
        this.bellBus.connect(this.master);
        this.master.connect(safety).connect(context.destination);
        this.rideLevel = this.gain(0);
        const lowCut = this.filter("highpass", 35, .707);
        const highCut = this.filter("lowpass", 1350, .707);
        this.rideLevel.connect(lowCut).connect(highCut).connect(this.motorBus);
        this.loadRide().catch(() => {
            $('status').textContent = 'Для загрузки записи движения нужен доступ к Freesound';
        });
        const room = context.createConvolver();
        room.buffer = this.impulse();
        this.wet = this.gain(.24);
        room.connect(this.wet).connect(this.bellBus);
        this.room = room;
        this.echo = context.createDelay(1);
        this.echo.delayTime.value = echoDelay;
        this.echoLevel = this.gain(0);
        this.echo.connect(this.echoLevel).connect(this.bellBus);
    }
    gain(value) {
        const node = this.ctx.createGain();
        node.gain.value = value;
        return node;
    }
    filter(type, frequency, quality) {
        const node = this.ctx.createBiquadFilter();
        node.type = type;
        node.frequency.value = frequency;
        node.Q.value = quality;
        return node;
    }
    impulse() {
        const frames = Math.round(this.ctx.sampleRate * 1.45);
        const buffer = this.ctx.createBuffer(2, frames, this.ctx.sampleRate);
        for (let channel = 0; channel < 2; channel++) {
            const samples = buffer.getChannelData(channel);
            for (let i = 0; i < frames; i++) {
                const t = i / this.ctx.sampleRate;
                samples[i] = (2 * Math.random() - 1) * Math.exp(-t * 6.8) * clamp(t / .035);
            }
            for (const [seconds, amplitude] of [[.031, .65], [.064, .33], [.112, .18]]) {
                samples[Math.round((seconds + channel * .004) * this.ctx.sampleRate)] += amplitude;
            }
        }
        return buffer;
    }
    smooth(param, value, seconds) {
        const t = this.ctx.currentTime;
        param.cancelScheduledValues(t);
        param.setTargetAtTime(value, t, seconds);
    }
    async loadRide() {
        // Public CC0 preview: Subtle quiet elevator ride, JoanCalsina, Freesound 867597.
        const response = await fetch("https://cdn.freesound.org/previews/867/867597_15370528-lq.mp3");
        if (!response.ok)
            throw Error("Recording unavailable");
        const buffer = await this.ctx.decodeAudioData(await response.arrayBuffer());
        const samples = buffer.getChannelData(0), rate = buffer.sampleRate;
        const hop = Math.round(rate * .10), frames = [];
        for (let i = 0; i + hop <= samples.length; i += hop) {
            let energy = 0, brightness = 0, peak = 0;
            for (let j = i + 1; j < i + hop; j++) {
                const v = samples[j];
                energy += v * v;
                brightness += (v - samples[j - 1]) ** 2;
                peak = Math.max(peak, Math.abs(v));
            }
            frames.push({ level: Math.sqrt(energy / hop), bright: brightness / (energy + 1e-12), peak });
        }
        const levels = frames.map(f => f.level).sort((a, b) => a - b);
        const median = levels[Math.floor(levels.length / 2)];
        let best = Infinity, start = 0;
        for (let i = 30; i + 45 < frames.length - 35; i++) {
            const span = frames.slice(i, i + 45);
            const mean = span.reduce((s, f) => s + f.level, 0) / span.length;
            if (mean < Math.max(.00005, median * .35))
                continue;
            const score = Math.max(...span.map(f => Math.abs(Math.log((f.level + 1e-7) / (mean + 1e-7))) +
                5 * f.bright + .045 * f.peak / (mean + 1e-7)));
            if (score < best) {
                best = score;
                start = i * hop;
            }
        }
        if (!Number.isFinite(best))
            throw Error("No steady motion");
        const n = 45 * hop, fade = Math.round(.22 * rate);
        const loop = this.ctx.createBuffer(1, n - fade, rate), out = loop.getChannelData(0);
        let sum = 0, peak = 0;
        for (let i = 0; i < out.length; i++) {
            let v = samples[start + i + fade];
            if (i >= out.length - fade) {
                const j = i - out.length + fade, t = j / fade;
                v = v * Math.cos(t * Math.PI / 2) + samples[start + j] * Math.sin(t * Math.PI / 2);
            }
            out[i] = v;
            sum += v * v;
            peak = Math.max(peak, Math.abs(v));
        }
        const gain = Math.min(.14 / Math.max(.00001, Math.sqrt(sum / out.length)), .8 / Math.max(.00001, peak));
        for (let i = 0; i < out.length; i++)
            out[i] *= gain;
        const source = this.ctx.createBufferSource();
        source.buffer = loop;
        source.loop = true;
        source.connect(this.rideLevel);
        source.start();
    }
    motor(speed, pressure) {
        this.smooth(this.rideLevel.gain, speed * (.54 + .14 * pressure), .09);
    }
    note(note, time, velocity = 1, decay = .9) {
        const fundamental = midi(note);
        const partials = [[1, .53, 1.3], [1.006, .17, 1.05], [2.41, .19, .59], [3.78, .09, .33], [5.17, .045, .18], [6.82, .018, .09]];
        for (const [ratio, weight, duration] of partials) {
            const tone = this.ctx.createOscillator();
            tone.type = "sine";
            tone.frequency.setValueAtTime(fundamental * ratio, time);
            const envelope = this.gain(.0001);
            const end = time + .035 + decay * duration;
            envelope.gain.setValueAtTime(.0001, time);
            envelope.gain.exponentialRampToValueAtTime(weight * velocity * .35, time + .004);
            envelope.gain.exponentialRampToValueAtTime(.0001, end);
            tone.connect(envelope);
            envelope.connect(this.bellBus);
            envelope.connect(this.room);
            envelope.connect(this.echo);
            tone.start(time);
            tone.stop(end + .012);
        }
    }
}
let engine, playing = false, zero = null, step = 0, echoOn = false, starting = false;
const beat = .54, cycle = 64 * beat, echoDelay = .405;
const tune = [
    [0, null, null, null], [3, null, 5, null], [0, null, null, -5], [2, null, null, null],
    [0, null, 3, 5], [7, null, 5, 3], [2, 5, null, 7], [9, null, 7, null],
    [7, 9, 12, 14], [12, null, 9, 7], [10, 12, 15, 14], [12, null, null, 7],
    [5, null, 3, null], [2, null, null, -5], [0, null, null, null], [null, null, null, null]
];
function schedule() {
    if (!playing)
        return;
    const t = engine.ctx.currentTime;
    while (zero + step * beat < t + .13) {
        const at = zero + step * beat, i = step % 64, bar = Math.floor(i / 4), phase = Math.floor(bar / 4), n = tune[bar][i % 4];
        if (at >= t - .03 && n !== null) {
            const when = Math.max(t + .004, at);
            engine.note(65 + n, when, [.68, .78, .92, .62][phase], phase === 2 ? 1.12 : 1.55);
            if (phase === 2 && i % 4 === 0)
                engine.note(58 + n, when + .018, .38, 1.3);
        }
        step++;
    }
}
setInterval(schedule, 35);
// Each numeral is one closed silhouette. Holes share an even-odd fill rule.
const glyphs = [
    'M0 0H30V24H0Z M7 6V18H23V6Z', 'M0 4L6 0H13V24H6V7L0 10Z',
    'M0 0H30V15H7V18H30V24H0V9H23V6H0Z', 'M0 0H30V24H0V18H23V15H5V9H23V6H0Z',
    'M0 0H7V10H20V0H27V10H31V16H27V24H20V16H0Z', 'M0 0H30V6H7V9H30V24H0V18H23V15H0Z',
    'M0 0H30V6H7V9H30V24H0Z M7 15V18H23V15Z', 'M0 0H30V5L16 24H8L21 6H0Z',
    'M0 0H30V24H0Z M7 5V9H23V5Z M7 15V19H23V15Z', 'M0 0H30V24H0V18H23V15H0Z M7 6V9H23V6Z'
];
function element(tag, parent) {
    const node = document.createElementNS('http://www.w3.org/2000/svg', tag);
    parent.append(node);
    return node;
}
function printNumber(group, n) {
    if (group.dataset.value === String(n))
        return;
    group.dataset.value = String(n);
    group.replaceChildren();
    const digits = String(n).split(''), width = d => d === '1' ? 13 : d === '4' ? 31 : 30;
    let x = -(digits.reduce((v, d) => v + width(d) + 4, -4)) / 2;
    for (const d of digits) {
        const path = element('path', group);
        path.setAttribute('d', glyphs[+d]);
        path.setAttribute('fill-rule', 'evenodd');
        path.setAttribute('transform', 'translate(' + x + ' 0)');
        x += width(d) + 4;
    }
}
const marks = Array.from({ length: 4 }, () => { const group = element('g', $('wheelMarks')), dot = element('circle', $('wheelMarks')); dot.setAttribute('r', 4); return { group, dot }; });
let frame;
function draw() {
    cancelAnimationFrame(frame);
    const beats = zero !== null ? Math.max(0, (engine.ctx.currentTime - zero) / beat) : 0;
    const pos = beats * 19 / 16, whole = Math.floor(pos), fraction = pos - whole;
    const floor = 1 + Math.floor(whole / 19) % 99;
    const upper = $('upper');
    printNumber(upper, floor);
    const enter = Math.min(1, (pos % 19) * 2), offset = playing && whole >= 19 ? (1 - enter) ** 2 * 6 : 0;
    upper.setAttribute('transform', 'translate(870 ' + (272 + offset) + ') scale(' + (floor < 10 ? 4 : 2.85) + ' 4)');
    marks.forEach(({ group, dot }, i) => {
        const j = i - 1, dx = (j - fraction) * 114, x = 870 + dx;
        printNumber(group, 5 * (1 + ((whole + j + 19) % 19)));
        group.setAttribute('transform', 'translate(' + x + ' ' + (567 + dx * dx * .0013) + ') rotate(' + (dx * .183) + ') scale(1.13 1.25)');
        dot.setAttribute('cx', x + 57);
        dot.setAttribute('cy', 581 + (dx + 57) ** 2 * .0013);
    });
    if (echoOn && zero !== null) {
        const elapsed = engine.ctx.currentTime - zero - echoDelay;
        const index = Math.floor(elapsed / beat);
        const age = elapsed - index * beat;
        const note = index >= 0 ? tune[Math.floor((index % 64) / 4)][index % 4] : null;
        const pulse = note === null ? 0 : Math.max(0, 1 - age / .48);
        const wave = $('echoWave');
        wave.setAttribute('rx', 30 + 20 * (1 - pulse));
        wave.setAttribute('ry', 29 + 19 * (1 - pulse));
        wave.setAttribute('opacity', pulse * .9);
        wave.setAttribute('stroke-width', 1 + 2 * pulse);
    }
    if (playing)
        frame = requestAnimationFrame(draw);
}
function tickMotor() {
    if (!playing)
        return;
    const t = Math.max(0, (engine.ctx.currentTime - zero) / cycle) % 1;
    const travel = (t * 4) % 1, intensity = Math.sin(Math.PI * t);
    const ease = x => x * x * (3 - 2 * x);
    const pulse = ease(clamp((travel - .025) / .23)) * ease(clamp((.88 - travel) / .21));
    engine.motor(pulse * (.40 + .48 * intensity), intensity);
}
setInterval(tickMotor, 45);
function setEcho() {
    echoOn = !echoOn;
    if (engine)
        engine.smooth(engine.echoLevel.gain, echoOn ? .56 : 0, .018);
    $('vary').setAttribute('aria-pressed', String(echoOn));
    $('vary').title = echoOn ? 'Выключить эхо' : 'Включить эхо';
    $('echoLamp').setAttribute('opacity', echoOn ? '1' : '0');
    $('echoWave').setAttribute('opacity', '0');
    $('status').textContent = echoOn ? 'Эхо включено' : 'Эхо выключено';
    draw();
}
async function toggle() {
    if (starting)
        return;
    starting = true;
    try {
        if (playing) {
            await engine.ctx.suspend();
            playing = false;
        }
        else {
            engine ??= new LiftSound(new (window.AudioContext || window.webkitAudioContext)(), .44);
            await engine.ctx.resume();
            if (zero === null)
                zero = engine.ctx.currentTime + .04;
            engine.smooth(engine.echoLevel.gain, echoOn ? .56 : 0, .018);
            playing = true;
            schedule();
        }
        $('play').setAttribute('aria-pressed', String(playing));
        $('play').title = playing ? 'Пауза' : 'Продолжить рейс';
        $('play').setAttribute('aria-label', $('play').title);
        draw();
    }
    finally {
        starting = false;
    }
}
$('play').onclick = toggle;
$('vary').onclick = setEcho;
draw();
