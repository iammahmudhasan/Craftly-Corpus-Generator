# 0042: Quick, steady pages

Date: 23 December 2026

## No page zoom in chat

Two fingers or a double tap enlarged the whole page in Chat, so the message field slid off the screen. Chat, Meetings and
an open call now behave like an app: `useNoZoom` (`src/lib/noZoom.ts`) sets `touch-action: pan-x pan-y`, limits the viewport
and refuses Safari's own gesture while they are open. Every other page keeps the zoom, because some of them are long texts.

A photo and a screen shown in a meeting have their own zoom (`src/lib/pictureZoom.ts`): two fingers, a double tap or the mouse
wheel, up to six times, moved with one finger. A swipe goes to the next photo only while the photo is whole.
