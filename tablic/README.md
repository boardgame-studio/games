# Tablić

A card game from Serbia and its neighbours, for two to four players. A card takes cards from the table that add up to its value. The rules follow [Pagat](https://www.pagat.com/fishing/tablic.html), with one rule from the [Serbian Wikipedia](https://sr.wikipedia.org/wiki/%D0%A2%D0%B0%D0%B1%D0%BB%D0%B8%D1%9B).

## Rules

1. **Teams.** Two or three players play alone. Four players play in two teams, and partners sit opposite each other.
2. **Dealing.** Four cards are dealt to the table, and six to each player. When all hands are empty, the next cards are dealt. With three players, the last hands have four cards. The player after the dealer begins, and the next deal has the next dealer.
3. **Values.** King 14, queen 13, jack 12, ace 1 or 11. Every other card has its number.
4. **Taking.** A played card takes a card of the same value, or a set of cards that add up to its value. It can take several sets. Taking is optional.
5. **Leaving.** A card that takes nothing stays on the table.
6. **Tabla.** A player who takes every card from the table gets 1 point. The last card of a deal does not count.
7. **The rest.** After the last card of a deal, the remaining cards go to the player who was the last to take cards.
8. **Points.** Each ace, king, queen, jack, and ten is 1 point, but the ten of diamonds is 2. The two of clubs is 1 point. The most cards are 3 points, but not when two teams share them.
9. **End.** The match ends after a deal in which a team has at least 101 points. The best score wins. After a tie for the best score, another deal follows.

The option `target` changes the points for the end of the match.

## Our decisions

- The sources do not agree about the rest of the cards. Pagat gives them to the dealer, and the Serbian article to the last player who took cards. When nobody has taken cards, they go to the dealer.
- The Serbian article ends the match as soon as a player has 101 points. We count the points only after a deal, like Pagat.
- A played ace always counts as 11. It takes other aces too, because an ace on the table can also be 11.
- Some players show the bottom card of the deck to everybody. This version does not.

## A turn has several commands

A card can take many different combinations of sets. One command for the whole turn would need a list of all of them. Instead, a player sends `PLAY_CARD`, then `TAKE` for each set, and `FINISH`. The turn ends by itself when no set is left. A played card cannot go back to the hand.

## Folders

The game follows the layout of [every game](https://github.com/boardgame-studio/core/blob/main/docs/decisions/projects.md). `core` (package `tablic`) holds the rules, with their tests. Two clients show it:

- `client/dom` (package `tablic-dom`) is the "HTML" client, written by hand with the DOM kit and the `dom` level of the playing-cards plugin. A card is played by dragging it to the table, by a double tap, or with Enter on the card and then on the table. Then each set that the card can take is a button, and pointing at one marks its cards on the table. The scores of the teams and of the last deal are in a panel that stays open on a wide screen.
- `client/pixi` (package `tablic-pixi`) is the "Pixi" client, drawn with Pixi through the Pixi kit and the `pixi` level of the playing-cards plugin. A card is dragged from the hand onto the open card it should take; the cards of that set light up while it is over them. To take several sets, the player taps the open cards first and then plays the card with a tap or a drag. The renderer then sends one `TAKE` for each chosen set, and `FINISH`. Without a choice, the open cards that can be taken light up after the card is played, and a tap takes their set. Taken cards slide to the pile of the team, which shows how many there are.
- `client/shared` (package `tablic-shared`) has the sounds of both clients: cards that are dealt, played and taken, your turn, and how the match ended. They come from `plugin-tabletop-sounds`.
