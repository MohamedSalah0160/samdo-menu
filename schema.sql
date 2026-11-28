CREATE TABLE IF NOT EXISTS menu_data (
  id smallint PRIMARY KEY,
  data jsonb NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);
