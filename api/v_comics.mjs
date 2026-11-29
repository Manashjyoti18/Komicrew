import fs from 'node:fs';
import path from 'node:path';

const SEEDED_COMICS = [
  {
    id: 1,
    slug: 'amazing-fantasy-15',
    title: 'Amazing Fantasy #15: Spider-Man!',
    creator: 'Stan Lee & Steve Ditko',
    category: 'Superheroes',
    genre: 'Action',
    art_style: 'Vintage 60s Marvel',
    synopsis: 'Introducing the amazing Spider-Man! High school student Peter Parker is bitten by a radioactive spider, gaining superhuman agility and wall-crawling power. When tragedy strikes Uncle Ben, Peter learns the eternal lesson: With great power comes great responsibility.',
    cover_url: 'assets/img/cover-amazing-fantasy-15.jpg',
    backdrop_url: 'assets/img/cover-amazing-fantasy-15.jpg',
    is_ai: 0,
    status: 'featured',
    is_trending: 1,
    is_hero: 1,
    age_rating: 'teen',
    views_count: 48502,
    likes_count: 3820,
    rating_avg: 5.0,
    total_pages: 39,
    folder: 'amazing-fantasy-15',
  },
  {
    id: 2,
    slug: 'marvel-comics-1',
    title: 'Marvel Comics #1 (1939)',
    creator: 'Carl Burgos & Bill Everett',
    category: 'Classic',
    genre: 'Sci-Fi',
    art_style: 'Golden Age Classic',
    synopsis: 'The historic genesis of the entire Marvel Universe! Featuring the groundbreaking debuts of Carl Burgos Human Torch, Bill Everett Sub-Mariner (Prince Namor of Atlantis), Paul Gustavson The Angel, and Ka-Zar the Great.',
    cover_url: 'assets/img/cover-marvel-comics-1.jpg',
    backdrop_url: 'assets/img/cover-marvel-comics-1.jpg',
    is_ai: 0,
    status: 'featured',
    is_trending: 1,
    is_hero: 0,
    age_rating: 'teen',
    views_count: 31201,
    likes_count: 2450,
    rating_avg: 4.95,
    total_pages: 68,
    folder: 'marvel-comics-1',
  },
  {
    id: 3,
    slug: 'captain-america-13',
    title: 'Captain America Comics #13 (1942)',
    creator: 'Joe Simon & Jack Kirby',
    category: 'Golden Age',
    genre: 'Action',
    art_style: 'Golden Age Classic',
    synopsis: 'Captain America and Bucky battle the secret League of the Unicorn and brave the eerie Lighthouse of Horror in classic World War II superhero adventures created by legends Joe Simon and Jack Kirby.',
    cover_url: 'assets/img/cover-captain-america-13.jpg',
    backdrop_url: 'assets/img/cover-captain-america-13.jpg',
    is_ai: 0,
    status: 'published',
    is_trending: 1,
    is_hero: 0,
    age_rating: 'teen',
    views_count: 21901,
    likes_count: 1640,
    rating_avg: 4.88,
    total_pages: 68,
    folder: 'captain-america-13',
  },
];

function getPublishedExtras() {
  try {
    const p = path.join('/tmp', 'komicrew_comics.json');
    if (fs.existsSync(p)) {
      const list = JSON.parse(fs.readFileSync(p, 'utf8'));
      return Array.isArray(list) ? list : [];
    }
  } catch {}
  return [];
}

function buildPages(comic) {
  if (Array.isArray(comic.pages) && comic.pages.length > 0) return comic.pages;
  if (comic.folder && comic.total_pages) {
    return Array.from({ length: comic.total_pages }, (_, idx) => {
      const num = String(idx + 1).padStart(2, '0');
      return { page_number: idx + 1, panel_number: idx + 1, image_url: `assets/comics/${comic.folder}/page-${num}.jpg` };
    });
  }
  return [{ page_number: 1, panel_number: 1, image_url: comic.cover_url || 'assets/img/cover-placeholder.png' }];
}

export default async function handler(req, res) {
  res.statusCode = 200;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');

  const url = new URL(req.url || '/', `http://${req.headers?.host || 'localhost'}`);
  const action = url.searchParams.get('action') || 'list';
  const comicId = url.searchParams.get('id');
  const chapterNum = Math.max(1, parseInt(url.searchParams.get('chapter') || '1', 10));
  const category = url.searchParams.get('category');
  const genre = url.searchParams.get('genre');
  const style = url.searchParams.get('style');
  const q = (url.searchParams.get('q') || '').trim().toLowerCase();

  const allComics = [...SEEDED_COMICS, ...getPublishedExtras()];

  if (action === 'get' || comicId) {
    const found = allComics.find((c) => c.slug === comicId || String(c.id) === String(comicId));
    if (!found) {
      res.statusCode = 404;
      return res.end(JSON.stringify({ success: false, error: 'Comic not found.', code: 404 }));
    }
    const pages = buildPages(found);
    const comic = {
      ...found,
      chapters: [{ id: found.id, comic_id: found.id, chapter_number: 1, title: 'Chapter 1', pages_count: pages.length }],
      current_chapter: {
        number: chapterNum,
        title: `Chapter ${chapterNum}`,
        total_pages: pages.length,
        pages,
      },
    };
    return res.end(JSON.stringify({ success: true, comic }));
  }

  let filtered = allComics.filter((c) => c.status !== 'archived' && c.status !== 'draft');
  if (category && category !== 'all') {
    filtered = filtered.filter((c) => String(c.category).toLowerCase() === category.toLowerCase());
  }
  if (genre && genre !== 'all') {
    filtered = filtered.filter((c) => String(c.genre).toLowerCase() === genre.toLowerCase());
  }
  if (style && style !== 'all') {
    filtered = filtered.filter((c) => String(c.art_style).toLowerCase() === style.toLowerCase());
  }
  if (q) {
    filtered = filtered.filter(
      (c) =>
        String(c.title).toLowerCase().includes(q) ||
        String(c.creator).toLowerCase().includes(q) ||
        String(c.genre).toLowerCase().includes(q) ||
        String(c.synopsis || '').toLowerCase().includes(q)
    );
  }

  return res.end(JSON.stringify({ success: true, comics: filtered }));
}
