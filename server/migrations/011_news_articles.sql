-- SKYROUTING NEWS CMS
-- Migration: 011_news_articles

BEGIN;

CREATE TABLE IF NOT EXISTS public.news_articles (
    id BIGSERIAL PRIMARY KEY,

    slug VARCHAR(220) NOT NULL UNIQUE,
    category VARCHAR(80) NOT NULL,
    headline VARCHAR(200) NOT NULL,
    summary VARCHAR(500) NOT NULL,
    body TEXT NOT NULL,

    featured_image_path TEXT,

    status VARCHAR(20) NOT NULL DEFAULT 'draft'
        CHECK (status IN ('draft', 'published')),

    published_at TIMESTAMPTZ,

    created_by BIGINT NOT NULL
        REFERENCES public.admin_users(id)
        ON DELETE RESTRICT,

    updated_by BIGINT NOT NULL
        REFERENCES public.admin_users(id)
        ON DELETE RESTRICT,

    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    CONSTRAINT news_articles_slug_not_empty
        CHECK (LENGTH(BTRIM(slug)) > 0),

    CONSTRAINT news_articles_category_not_empty
        CHECK (LENGTH(BTRIM(category)) > 0),

    CONSTRAINT news_articles_headline_not_empty
        CHECK (LENGTH(BTRIM(headline)) > 0),

    CONSTRAINT news_articles_summary_not_empty
        CHECK (LENGTH(BTRIM(summary)) > 0),

    CONSTRAINT news_articles_body_not_empty
        CHECK (LENGTH(BTRIM(body)) > 0)
);

CREATE INDEX IF NOT EXISTS
    idx_news_articles_publication
ON public.news_articles
    (published_at DESC, id DESC)
WHERE status = 'published';

CREATE INDEX IF NOT EXISTS
    idx_news_articles_status_updated
ON public.news_articles
    (status, updated_at DESC);

CREATE INDEX IF NOT EXISTS
    idx_news_articles_category
ON public.news_articles
    (category);

COMMENT ON TABLE public.news_articles
IS 'Stores Skyrouting official news articles, drafts, publications and featured image paths.';

COMMIT;
