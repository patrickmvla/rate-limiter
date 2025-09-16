export enum LogLevel {
  DEBUG = 0,
  INFO = 1,
  WARN = 2,
  ERROR = 3,
  NONE = 4
}

export interface LoggerOptions {
  level?: LogLevel;
  prefix?: string;
  timestamp?: boolean;
  colors?: boolean;
}

export interface ILogger {
  debug(message: string, ...args: any[]): void;
  info(message: string, ...args: any[]): void;
  warn(message: string, ...args: any[]): void;
  error(message: string, error?: Error, ...args: any[]): void;
}

export class Logger implements ILogger {
  private level: LogLevel;
  private prefix: string;
  private timestamp: boolean;
  private colors: boolean;

  constructor(options: LoggerOptions = {}) {
    this.level = options.level ?? LogLevel.INFO;
    this.prefix = options.prefix ?? '[RateLimiter]';
    this.timestamp = options.timestamp ?? true;
    this.colors = options.colors ?? true;
  }

  private formatMessage(level: string, message: string): string {
    const parts: string[] = [];
    
    if (this.timestamp) {
      parts.push(new Date().toISOString());
    }
    
    if (this.prefix) {
      parts.push(this.prefix);
    }
    
    parts.push(`[${level}]`);
    parts.push(message);
    
    return parts.join(' ');
  }

  private colorize(text: string, color: string): string {
    if (!this.colors) return text;
    
    const colors: Record<string, string> = {
      reset: '\x1b[0m',
      red: '\x1b[31m',
      yellow: '\x1b[33m',
      blue: '\x1b[34m',
      gray: '\x1b[90m'
    };
    
    return `${colors[color] || ''}${text}${colors.reset}`;
  }

  debug(message: string, ...args: any[]): void {
    if (this.level <= LogLevel.DEBUG) {
      const formatted = this.formatMessage('DEBUG', message);
      console.log(this.colorize(formatted, 'gray'), ...args);
    }
  }

  info(message: string, ...args: any[]): void {
    if (this.level <= LogLevel.INFO) {
      const formatted = this.formatMessage('INFO', message);
      console.log(this.colorize(formatted, 'blue'), ...args);
    }
  }

  warn(message: string, ...args: any[]): void {
    if (this.level <= LogLevel.WARN) {
      const formatted = this.formatMessage('WARN', message);
      console.warn(this.colorize(formatted, 'yellow'), ...args);
    }
  }

  error(message: string, error?: Error, ...args: any[]): void {
    if (this.level <= LogLevel.ERROR) {
      const formatted = this.formatMessage('ERROR', message);
      console.error(this.colorize(formatted, 'red'), ...args);
      if (error && error.stack) {
        console.error(this.colorize(error.stack, 'red'));
      }
    }
  }
}

// Singleton instance
export const logger = new Logger();