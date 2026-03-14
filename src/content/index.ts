import type { BackgroundToContentMessage } from '@/shared/messages';
import { handleMessage } from './executor';

chrome.runtime.onMessage.addListener((message: BackgroundToContentMessage) => {
  handleMessage(message);
});
