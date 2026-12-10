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

### Option B: Bookmark button (no extension needed)

1. Open the install page: <https://bradynoscarmclean.github.io/Text-Based-Snap-/>
2. Drag the blue **Type blocks** button onto your bookmarks bar.
3. Open Snap! and click **Type blocks** in the bookmarks bar.

Or make a new bookmark yourself and paste this in as its URL:

```
javascript:(function(){if(window.TextSnap){window.TextSnap.toggle();return;}fetch('https://raw.githubusercontent.com/bradynoscarmclean/Text-Based-Snap-/main/text-snap.js?t='+Date.now()).then(function(r){if(!r.ok){throw new Error('GitHub said '+r.status);}return r.text();}).then(function(code){(0,eval)(code);}).catch(function(e){alert('Text-Based Snap! could not load: '+e.message);});})();
```

The bookmark always loads the newest version from this repo, so you only set it up once.
Clicking it again hides or shows the panel.

## How to type blocks

The box shows **all of the selected sprite's scripts as text**, and it works both ways:

- **Type, then click Add** (or press **Ctrl+Enter**, ⌘+Enter on Mac) to make the blocks match
  the text. Scripts you changed are swapped for the new version in the same spot, new scripts
  are added below, and scripts you deleted from the text are removed. Scripts you didn't
  change are left alone. If a line has a mistake, nothing changes and the panel tells you
  which line is wrong.
- **Change blocks with the mouse** (drag in a block, snap blocks together, type in a slot,
  delete a script) and the text updates by itself.
- If you've typed something and haven't clicked Add yet, the box won't overwrite your typing.
  Scripts you drag in meanwhile are added to the end of the text.

Each sprite has its own text, so switching sprites switches the text. A new project starts
with an empty box.

To find a script in the text, **right-click it and choose "edit as text"**. Its text gets
selected in the box. (Snap! comments attached to a script are not kept when the script is
changed from the text.)

### Editor keys

| Key | What it does |
| --- | --- |
| typing | shows a menu of matching blocks and variables |
| **Tab** | picks the highlighted suggestion; otherwise jumps to the next value in the line |
| **↑ ↓** / **Esc** | choose a suggestion / close the menu |
| **Enter** | new line with the same indent (one more after `forever`, `if`, `repeat`, …) |
| **Enter** on an empty line after a script | ends the script, adds it to the sprite and starts the next one at the left |
| **Backspace** in the indent | removes a whole indent level |
| **Tab** / **Shift+Tab** with lines highlighted | indent / outdent those lines |

Drag the window's edges or corners to resize it. **Fill** puts it against the left side of the
stage at full height (drag its left edge to make it wider or thinner), and **Float** turns it
back into a window.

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

- Units are optional: `wait 1`, `move 10`, `turn right 90`, `say hi for 2`,
  `set size to 50`, `glide 1 to x: 0 y: 0` (`secs`, `steps`, `degrees`, `%`, `beats`
  and `bpm` can be left out).
- `go to 100 100` (or `go to (100, 100)`) is a shortcut for `go to x: 100 y: 100`, and
  `glide 1 to 100 100` works the same way.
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
