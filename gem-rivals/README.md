# Gem Rivals

A game for two players. They take gems from a board, buy jewel cards, and race to points, crowns, or one color. The rules are those of Splendor Duel. The name, the look, and every image are our own: the images are drawn from the card data in `src/presentation/art.ts`.

## Rules

1. **Tokens.** 25 tokens: 4 of each color (white, blue, green, red, black), 2 pearls, and 3 gold. At the start, they fill the board of 5 × 5 spaces in a spiral from the middle.
2. **Cards.** 67 jewel cards in three levels: 30, 24, and 13. Five, four, and three of them lie open. A taken card is replaced from its deck.
3. **Privileges.** There are 3. The second player starts with one.
4. **A turn.** First, the player may use privileges: each one takes a gem or a pearl from the board. Then the player may refill the board from the bag, and the other player gets a privilege. Then the player does one main action:
   - **Take** 1 to 3 gems or pearls in one line: a row, a column, or a diagonal, without gaps and without gold. Three of one color, or both pearls, give the other player a privilege.
   - **Reserve** a card: take a gold token and an open card, or the top card of a deck. A player has at most 3 reserved cards.
   - **Buy** an open or reserved card. Each bonus of a color makes the cost one gem lower. Gold pays for any gem or pearl. The tokens go back to the bag.
5. **Abilities.** Another turn, one more token of the card's color, a gem or a pearl from the other player, or a privilege. A joker joins a color of the player's cards, and needs a card with a bonus.
6. **Royal cards.** At 3 and at 6 crowns, a player takes one of 4 royal cards: 3 points, or 2 points with a privilege, a token of the other player, or another turn.
7. **Tokens limit.** At the end of a turn, a player has at most 10 tokens, and returns the rest to the bag.
8. **The end.** A player wins at the end of their turn with 20 points, 10 crowns, or 10 points of cards of one color.

When nobody has a privilege left, the player who should get one takes it from the other player.

## Our decisions

- Two pearls and a gem also give the other player a privilege, as the rule says "both pearls".
- A player who can do nothing must refill the board. When the bag is empty too, the player passes.
- The other player sees a card that was reserved from the open cards, and only the level of a card from a deck.
- The payment is automatic: own gems and pearls first, gold for the rest.

## Renderers

- **Table** (`src/presentation`): the scene adapter, drawn with Pixi.
- **HTML** (`renderers/dom`): its own package, in HTML and CSS with the DOM kit. It knows only the types of the core. Players can:
  - tap gems on the board and take them with a button;
  - tap a card to buy or reserve it;
  - drag a card or a deck to their own panel.

  Its browser tests use the renderer testkit, and play a whole match against the real rules.

Choose one under **Renderer** in the Studio.

## Images

`UPDATE_ASSETS=1 pnpm vitest run packages/game-examples/gem-rivals/test/art.test.ts` draws the images again after a change of the cards or of `src/presentation/art.ts`.
