# Text-Based Snap!

Type your [Snap!](https://snap.berkeley.edu) blocks instead of dragging them.
Each line you type turns into a normal Snap! block in the scripting area.
The words are the same words that are written on the blocks.

```
when green flag clicked
go to x: 0 y: 0
point in direction 90
repeat 10
    move 10 steps
    turn right 36 degrees
say [Done!] for 2 secs
```

The script only runs in **your** browser. It doesn't change Snap! for anyone else,
and your projects still save and share like normal Snap! projects.

## Install (pick one)

### Option A: Tampermonkey (loads automatically every time)

1. Install the [Tampermonkey](https://www.tampermonkey.net/) browser extension.
2. Open Tampermonkey → **Create a new script**, delete what's there, paste in all of
   [`text-snap.js`](text-snap.js) and save.
3. Open <https://snap.berkeley.edu/snap/snap.html>. A **Type blocks** panel appears in
   the bottom-right corner.

### Option B: Bookmarklet (no extension needed)

Make a new bookmark and paste this in as its URL:

```
javascript:(function(){var s=document.createElement('script');s.src='https://cdn.jsdelivr.net/gh/bradynoscarmclean/Text-Based-Snap-@main/text-snap.js?'+Date.now();document.body.appendChild(s);})();
```

Open Snap! and click the bookmark. Clicking it again hides or shows the panel.

## How to type blocks

Click **Add** or press **Ctrl+Enter** (⌘+Enter on Mac) to build. If a line has a
mistake, nothing is added and the panel tells you which line is wrong.

Click **Replace** (or press **Ctrl+Shift+Enter**) to swap the blocks you added last for
what's in the box now. They go in the same spot. Blocks you made yourself are never touched.

### Editor keys

| Key | What it does |
| --- | --- |
| typing | shows a menu of matching blocks and variables |
| **Tab** | picks the highlighted suggestion; otherwise jumps to the next value in the line |
| **↑ ↓** / **Esc** | choose a suggestion / close the menu |
| **Enter** | new line with the same indent (one more after `forever`, `if`, `repeat`, …) |
| **Tab** / **Shift+Tab** with lines highlighted | indent / outdent those lines |

Drag the window's edges or corners to resize it. **Fill** makes it cover the scripting area,
and **Float** turns it back into a window.

| What you want | How to type it | Example |
| --- | --- | --- |
| A block | the words on the block, with the values in the slots | `move 10 steps` |
| Text with spaces | square brackets or quotes | `say [Hello there!]` |
| A reporter inside a slot | round brackets | `say (x position)` |
| A true/false block inside a slot | pointy brackets | `if <mouse down?>` |
| A variable | its name in round brackets | `move (speed) steps` |
| Maths | spaces around the operator | `set [score] to ((score) + 1)` |
| Dropdown choices | the choice's name | `go to (random position)` |
| Colours | a name, a `#` code or red, green, blue numbers | `set pen color to [red]`, `<touching [#00ff00]?>`, `set pen color to (0, 128, 255)` |
| Blocks inside a C-block | indent them (Tab or 4 spaces) | see below |
| `else` | `else` on its own line | see below |
| A new script | leave a blank line | |
| A comment that isn't built | start with `//` | `// my game` |

Some useful details:

- `go to (0, 0)` works as a shortcut for `go to x: 0 y: 0`.
- `glide 1 secs to (10, 20)` is a shortcut too.
- Arrow pictures on blocks are typed as words: `turn right 15 degrees`,
  `turn left 15 degrees`, `when green flag clicked`.
- Put spaces around `<` and `>` when you mean "less than" or "greater than":
  `<(score) > 10>`.
- Your own custom blocks work too. Type them the way they read.

```
when green flag clicked
forever
    if <touching (mouse-pointer)?>
        say (join [x is ] (x position))
    else
        go to (random position)
        change [color] effect by 25
    wait 0.5 secs
```

The blocks are added to the sprite you have selected, below any scripts already there.
Your text is saved in the browser, so it is still there next time.
