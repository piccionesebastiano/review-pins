import { createReviewHandler } from 'review-pins/server';
import { createFileStore } from 'review-pins/node';

// Notes go to a JSON file next to the app; swap in createPostgresStore(pool) to share them with a team.
const handler = createReviewHandler({
  store: createFileStore(process.env.REVIEW_PINS_FILE ?? '.review-pins/comments.json'),
  // Also answer through a tunnel when testing on a phone: allowedHosts: ['*.ngrok-free.app'],
});

export { handler as GET, handler as POST, handler as PATCH };
