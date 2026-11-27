-- review-pins: notes left on a site under review. PostgreSQL 13+.
-- author is an optional nickname typed by the reviewer; no IP, user agent or contact data is stored.
CREATE TABLE IF NOT EXISTS review_comments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  page_path text NOT NULL CHECK(page_path ~ '^/' AND char_length(page_path) <= 300),
  selector text NOT NULL CHECK(char_length(selector) BETWEEN 1 AND 600),
  element_text text NOT NULL DEFAULT '' CHECK(char_length(element_text) <= 120),
  x_ratio numeric(5,4) NOT NULL CHECK(x_ratio BETWEEN 0 AND 1),
  y_ratio numeric(5,4) NOT NULL CHECK(y_ratio BETWEEN 0 AND 1),
  viewport_width integer NOT NULL CHECK(viewport_width BETWEEN 200 AND 8000),
  viewport_height integer NOT NULL CHECK(viewport_height BETWEEN 200 AND 8000),
  device text NOT NULL CHECK(device IN ('mobile','tablet','desktop')),
  author text NOT NULL DEFAULT '' CHECK(char_length(author) <= 60),
  body text NOT NULL CHECK(char_length(btrim(body)) BETWEEN 1 AND 2000),
  status text NOT NULL DEFAULT 'OPEN' CHECK(status IN ('OPEN','DONE')),
  resolved_at timestamptz,
  CHECK((status = 'DONE') = (resolved_at IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS review_comments_page ON review_comments(page_path, created_at);
CREATE INDEX IF NOT EXISTS review_comments_open ON review_comments(created_at) WHERE status = 'OPEN';
