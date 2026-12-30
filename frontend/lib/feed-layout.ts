export type FeedLayout = 'list' | 'cards';
export const FEED_LAYOUT_KEY = 'reader.feed.layout';

/** Layout is a browser-local preference, never part of article or account state. */
export const parseFeedLayout = (value: string | null): FeedLayout => value === 'cards' ? 'cards' : 'list';
