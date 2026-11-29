import { PARTICLE_CONFIG } from './constants.js';

const POPUP_LIFE = 1.0;       // seconds
const POPUP_FADE = 1 / 3;     // last third fades out
const POPUP_SPEED = -54;      // px/s upward
const ALL_CLEAR_DECAY = 2.4;  // flash intensity per second

/**
 * Pooled spark system and floating text popups for line clears, T-Spins, and All-Clears.
 * All timing is in seconds so effects run identically at 60 Hz and 144 Hz.
 * No shadowBlur and no additive blending: sparks stay cheap and never blow out to white.
 */
export class ParticleSystem {
    constructor() {
        this.pool = Array.from({ length: PARTICLE_CONFIG.MAX_PARTICLES }, () => ({
            active: false,
            x: 0,
            y: 0,
            vx: 0,
            vy: 0,
            size: 2,
            life: 0,
            maxLife: 1,
            color: '#00fff7'
        }));
        this.cursor = 0;
        this.popups = [];
        this.allClearFlash = 0;
    }

    reset() {
        for (let i = 0; i < this.pool.length; i++) this.pool[i].active = false;
        this.popups = [];
        this.allClearFlash = 0;
    }

    /**
     * Spawns sparks for a set of cleared rows. Spark count scales sub-linearly with lines.
     * @param {{y: number, colors: string[]}[]} rows Row top (canvas px) and per-cell colors
     * @param {number} cols Number of columns
     * @param {number} cellSize Logical cell size in px
     */
    spawnLineClear(rows, cols, cellSize) {
        if (!rows || rows.length === 0) return;
        const lineCount = Math.min(rows.length, 4);
        const total = PARTICLE_CONFIG.SPARKS_PER_CLEAR[lineCount];
        const perRow = Math.max(4, Math.floor(total / rows.length));
        const centerX = (cols * cellSize) / 2;
        const { MIN_LIFE, MAX_LIFE } = PARTICLE_CONFIG;

        for (const { y: rowTop, colors } of rows) {
            const rowCenterY = rowTop + cellSize / 2;
            for (let i = 0; i < perRow; i++) {
                const col = Math.floor(((i + 0.5) / perRow) * cols);
                const x = (col + 0.5) * cellSize;
                const dirX = x < centerX ? -1 : 1;
                this._emit(
                    x,
                    rowCenterY + (Math.random() - 0.5) * cellSize * 0.5,
                    (70 + Math.random() * 140) * dirX,
                    (Math.random() - 0.35) * 90,
                    2 + Math.random() * 2,
                    MIN_LIFE + Math.random() * (MAX_LIFE - MIN_LIFE),
                    colors[col] || '#00fff7'
                );
            }
        }
    }

    _emit(x, y, vx, vy, size, maxLife, color) {
        const p = this.pool[this.cursor];
        this.cursor = (this.cursor + 1) % this.pool.length;
        p.active = true;
        p.x = x;
        p.y = y;
        p.vx = vx;
        p.vy = vy;
        p.size = size;
        p.life = maxLife;
        p.maxLife = maxLife;
        p.color = color;
    }

    /**
     * Spawns a floating text popup.
     */
    spawnPopup(text, subText, x, y, color = '#00fff7') {
        // Offset slightly if another popup is nearby
        const offset = this.popups.length * 24;
        this.popups.push({ text, subText, x, y: y - offset, alpha: 1, color, life: POPUP_LIFE });
    }

    triggerAllClearFlash() {
        this.allClearFlash = 1.0;
    }

    /** @param {number} dt Seconds since last update */
    update(dt) {
        const step = Math.min(Math.max(dt, 0), PARTICLE_CONFIG.MAX_DT);
        if (step === 0) return;
        const drag = Math.pow(PARTICLE_CONFIG.DRAG, step * 60);
        const gravity = PARTICLE_CONFIG.GRAVITY * step;

        for (let i = 0; i < this.pool.length; i++) {
            const p = this.pool[i];
            if (!p.active) continue;
            p.life -= step;
            if (p.life <= 0) {
                p.active = false;
                continue;
            }
            p.vx *= drag;
            p.vy = p.vy * drag + gravity;
            p.x += p.vx * step;
            p.y += p.vy * step;
        }

        for (let i = this.popups.length - 1; i >= 0; i--) {
            const pop = this.popups[i];
            pop.y += POPUP_SPEED * step;
            pop.life -= step;
            const fadeStart = POPUP_LIFE * POPUP_FADE;
            pop.alpha = pop.life < fadeStart ? Math.max(0, pop.life / fadeStart) : 1;
            if (pop.life <= 0) this.popups.splice(i, 1);
        }

        if (this.allClearFlash > 0) {
            this.allClearFlash = Math.max(0, this.allClearFlash - ALL_CLEAR_DECAY * step);
        }
    }

    render(ctx, width, height) {
        ctx.save();
        for (let i = 0; i < this.pool.length; i++) {
            const p = this.pool[i];
            if (!p.active) continue;
            const t = p.life / p.maxLife;
            const alpha = t * t * PARTICLE_CONFIG.MAX_ALPHA; // quadratic fade clears fast
            // Soft colored halo + small bright core instead of shadowBlur
            ctx.globalAlpha = alpha * 0.55;
            ctx.fillStyle = p.color;
            ctx.fillRect(p.x - p.size, p.y - p.size, p.size * 2, p.size * 2);
            ctx.globalAlpha = alpha;
            ctx.fillStyle = '#ffffff';
            ctx.fillRect(p.x - p.size / 2, p.y - p.size / 2, p.size, p.size);
        }
        ctx.restore();

        if (this.popups.length > 0) {
            ctx.save();
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.shadowBlur = 8; // at most a few text draws per frame
            for (let i = 0; i < this.popups.length; i++) {
                const pop = this.popups[i];
                ctx.globalAlpha = pop.alpha;
                ctx.shadowColor = pop.color;
                ctx.fillStyle = '#ffffff';
                ctx.font = 'bold 16px system-ui, -apple-system, sans-serif';
                ctx.fillText(pop.text, pop.x, pop.y);
                if (pop.subText) {
                    ctx.fillStyle = pop.color;
                    ctx.font = 'bold 13px system-ui, -apple-system, sans-serif';
                    ctx.fillText(pop.subText, pop.x, pop.y + 18);
                }
            }
            ctx.restore();
        }

        if (this.allClearFlash > 0) {
            ctx.save();
            ctx.globalAlpha = this.allClearFlash * 0.45;
            ctx.fillStyle = '#ffffff';
            ctx.fillRect(0, 0, width, height);
            ctx.restore();
        }
    }
}
