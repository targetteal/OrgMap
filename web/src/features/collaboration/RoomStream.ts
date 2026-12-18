// A board's preview selection changes as cards enter and leave the viewport.
// Replacing the stream must not briefly remove the member from the workshop.
export class RoomStream {
  current: EventSource | null = null;
  private retryAfter = 0;
  private activeQuery?: string;
  private pending?: {
    source: EventSource;
    query: string;
    timer: ReturnType<typeof setTimeout>;
  };
  constructor(
    private create: (query: string) => EventSource,
    private bind: (source: EventSource) => void,
  ) {}

  private cancel() {
    const previous = this.pending;
    this.pending = undefined;
    if (!previous) return;
    clearTimeout(previous.timer);
    previous.source.close();
  }
  connect(query: string) {
    if (this.pending?.query === query) return;
    this.cancel();
    if (
      this.current &&
      this.activeQuery === query &&
      this.current.readyState !== 2
    )
      return;
    if (this.current?.readyState === 1 && Date.now() < this.retryAfter) return;
    const source = this.create(query);
    const activate = () => {
      const old = this.current;
      this.current = source;
      this.activeQuery = query;
      this.bind(source);
      old?.close();
    };
    if (this.current?.readyState !== 1) {
      activate();
      return;
    }
    // A failed replacement must leave the healthy stream alone. The next
    // room refresh can retry, including when the browser ran out of sockets.
    const abandon = () => {
      if (this.pending?.source === source) {
        this.retryAfter = Date.now() + 3000;
        this.cancel();
      }
    };
    this.pending = { source, query, timer: setTimeout(abandon, 6000) };
    source.onerror = abandon;
    source.onopen = () => {
      if (this.pending?.source !== source) return;
      clearTimeout(this.pending.timer);
      this.pending = undefined;
      source.onopen = null;
      source.onerror = null;
      activate();
    };
  }
  close() {
    this.cancel();
    const old = this.current;
    this.current = null;
    this.activeQuery = undefined;
    this.retryAfter = 0;
    old?.close();
  }
}
