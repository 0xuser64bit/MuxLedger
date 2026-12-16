export interface LoginActionState {
  readonly error: string | null;
}

export interface ActionState {
  readonly status: 'idle' | 'success' | 'error';
  readonly message: string | null;
  readonly fieldErrors?: Readonly<Record<string, string>>;
  readonly createdId?: string;
  readonly createdLabel?: string;
}
