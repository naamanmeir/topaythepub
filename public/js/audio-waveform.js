(function (scope) {
    'use strict';

    function waveform(buffer, columns = 320) {
        const view = new DataView(buffer);
        const text = (offset, length) => Array.from({ length }, (_, i) => String.fromCharCode(view.getUint8(offset + i))).join('');
        if (view.byteLength < 44 || text(0, 4) !== 'RIFF' || text(8, 4) !== 'WAVE' ||
            view.getUint32(4, true) !== view.byteLength - 8) throw new Error('invalid_wave');
        let format;
        let data;
        for (let offset = 12; offset + 8 <= view.byteLength;) {
            const name = text(offset, 4);
            const size = view.getUint32(offset + 4, true);
            const start = offset + 8;
            if (start + size + size % 2 > view.byteLength) throw new Error('invalid_wave');
            if (name === 'fmt ') {
                if (size !== 16 || view.getUint16(start, true) !== 1) throw new Error('invalid_wave');
                format = { channels: view.getUint16(start + 2, true), rate: view.getUint32(start + 4, true),
                    align: view.getUint16(start + 12, true), bits: view.getUint16(start + 14, true) };
            } else if (name === 'data') data = { start, size };
            offset = start + size + size % 2;
        }
        if (!format || !data || ![1, 2].includes(format.channels) || ![8, 16].includes(format.bits) ||
            !format.rate || format.align !== format.channels * format.bits / 8 || !data.size || data.size % format.align) {
            throw new Error('invalid_wave');
        }
        const frames = data.size / format.align;
        const peaks = new Float32Array(columns * 2);
        for (let frame = 0; frame < frames; frame++) {
            const column = Math.floor(frame * columns / frames) * 2;
            for (let channel = 0; channel < format.channels; channel++) {
                const offset = data.start + frame * format.align + channel * format.bits / 8;
                const value = format.bits === 16 ? view.getInt16(offset, true) / 32768 : (view.getUint8(offset) - 128) / 128;
                peaks[column] = Math.min(peaks[column], value);
                peaks[column + 1] = Math.max(peaks[column + 1], value);
            }
        }
        return { peaks, duration: frames / format.rate };
    }

    if (typeof module === 'object' && module.exports) {
        module.exports = { waveform };
    } else {
        scope.onmessage = async event => {
            try {
                const response = await fetch(`/manage/audio/file/${encodeURIComponent(event.data.id)}`, { cache: 'no-store' });
                if (!response.ok) throw new Error(`HTTP ${response.status}`);
                const result = waveform(await response.arrayBuffer());
                scope.postMessage({ peaks: result.peaks.buffer, duration: result.duration }, [result.peaks.buffer]);
            } catch (error) {
                scope.postMessage({ error: error.message });
            }
        };
    }
}(typeof self === 'undefined' ? globalThis : self));
