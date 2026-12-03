/**
 * Recording stand-in for the Supabase admin client, for unit tests.
 * Every query is captured as an Op; `respond` decides what each one returns.
 */
export type OpKind = "select" | "insert" | "update" | "upsert" | "delete";

export interface Op {
  table: string;
  kind: OpKind;
  payload?: unknown;
  filters: Array<[string, string, unknown]>;
}

export interface QueryResult {
  data: unknown;
  error: { message: string } | null;
}

export type Responder = (op: Op) => QueryResult;

const ok = (data: unknown = null): QueryResult => ({ data, error: null });

export function createRecordingClient(respond: Responder = () => ok()) {
  const ops: Op[] = [];

  function from(table: string) {
    const op: Op = { table, kind: "select", filters: [] };
    ops.push(op);
    const result = () => respond(op);

    const builder: Record<string, unknown> = {};
    const write = (kind: OpKind) => (payload?: unknown) => {
      op.kind = kind;
      op.payload = payload;
      return builder;
    };
    const filter = (name: string) => (col: string, val: unknown) => {
      op.filters.push([name, col, val]);
      return builder;
    };

    Object.assign(builder, {
      // select() after a write keeps the write kind (e.g. insert().select("id")).
      select: () => builder,
      insert: write("insert"),
      update: write("update"),
      upsert: write("upsert"),
      delete: write("delete"),
      eq: filter("eq"),
      in: filter("in"),
      is: filter("is"),
      neq: filter("neq"),
      order: () => builder,
      limit: () => builder,
      maybeSingle: async () => result(),
      single: async () => result(),
      then: (onFulfilled: (value: QueryResult) => unknown, onRejected?: (e: unknown) => unknown) =>
        Promise.resolve(result()).then(onFulfilled, onRejected),
    });
    return builder;
  }

  return { client: { from }, ops };
}

export function filterValue(op: Op, column: string): unknown {
  return op.filters.find(([, col]) => col === column)?.[2];
}

export { ok };
