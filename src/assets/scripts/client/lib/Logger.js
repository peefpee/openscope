import { LOG } from '../constants/logLevel';

/**
 * Client-side debug logger that stores log entries in memory and can
 * export them to a downloadable file.
 *
 * Browser security prevents client-side JS from writing directly to the
 * filesystem, so entries are buffered here and exported on demand.
 *
 * @class Logger
 */
export class Logger {
    /**
     * @constructor
     */
    constructor() {
        /**
         * Buffered log entries.
         *
         * @property _entries
         * @type {array<object>}
         * @private
         */
        this._entries = [];

        /**
         * Maximum number of entries to keep in memory before dropping old ones.
         *
         * @property _maxEntries
         * @type {number}
         * @private
         */
        this._maxEntries = 1000;

        /**
         * Minimum level to record (default DEBUG = record everything).
         *
         * @property _level
         * @type {number}
         * @private
         */
        this._level = LOG.DEBUG;
    }

    /**
     * Record a log entry.
     *
     * @method log
     * @param message {string|object}
     * @param level {number} [default=LOG.INFO]
     * @chainable
     */
    log(message, level = LOG.INFO) {
        if (level < this._level) {
            return this;
        }

        const entry = {
            time: new Date().toISOString(),
            level,
            levelName: Logger.levelName(level),
            message: typeof message === 'object' ? JSON.stringify(message) : String(message)
        };

        this._entries.push(entry);

        if (this._entries.length > this._maxEntries) {
            this._entries.shift();
        }

        return this;
    }

    /**
     * Get all buffered entries.
     *
     * @method getEntries
     * @return {array<object>}
     */
    getEntries() {
        return this._entries.slice();
    }

    /**
     * Clear all buffered entries.
     *
     * @method clear
     * @chainable
     */
    clear() {
        this._entries = [];

        return this;
    }

    /**
     * Set the minimum log level to record.
     *
     * @method setLevel
     * @param level {number}
     * @chainable
     */
    setLevel(level) {
        this._level = level;

        return this;
    }

    /**
     * Export buffered entries as a downloadable .log file.
     *
     * @method download
     * @param filename {string} [default='openscope-debug.log']
     */
    download(filename = 'openscope-debug.log') {
        const lines = this._entries.map(entry => {
            const pad = (n) => String(n).padStart(2, '0');
            const date = new Date(entry.time);
            const ts = [
                date.getFullYear(),
                pad(date.getMonth() + 1),
                pad(date.getDate())
            ].join('-') + ' ' + [
                pad(date.getHours()),
                pad(date.getMinutes()),
                pad(date.getSeconds())
            ].join(':');

            return `[${ts}] [${entry.levelName}] ${entry.message}`;
        }).join('\n');

        const blob = new Blob([lines], { type: 'text/plain' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');

        a.href = url;
        a.download = filename;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
    }

    /**
     * Convert a numeric LOG level to its string name.
     *
     * @method levelName
     * @param level {number}
     * @static
     * @return {string}
     */
    static levelName(level) {
        const names = {
            0: 'DEBUG',
            1: 'INFO',
            2: 'WARN',
            3: 'ERROR',
            4: 'FATAL'
        };

        return names[level] || 'UNKNOWN';
    }
}

export default new Logger();
