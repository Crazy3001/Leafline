<script lang="ts">
  // A character's look (cut from the game's Character Info window) drawn crisply: the game's pixels
  // made bigger by whole numbers only, never smoothed. "bust" fills a small round badge with the
  // head and shoulders; "whole" stands the character on the box's floor; "stage" does the same at
  // twice the game's size, shrinking only a look too big for the box (a pet, a tall hat).
  import type { CharacterLook } from "$lib/types";

  let {
    look,
    size,
    height = size,
    crop = "whole",
  }: {
    look: CharacterLook;
    /** The box it fills, in CSS pixels: its width, and its height where it isn't square. */
    size: number;
    height?: number;
    crop?: "bust" | "whole" | "fit" | "stage";
  } = $props();

  const scale = $derived.by(() => {
    if (crop === "bust") return Math.max(1, Math.floor(size / (look.width * 0.9)));
    const fit = Math.min(size / look.width, height / look.height);
    if (crop === "stage") return Math.min(2, fit);
    return fit >= 1 ? Math.floor(fit) : fit;
  });

  /** The share of the picture that is empty below the feet, so "stage" can stand them on its floor. */
  let under = $state(0);

  function measure(event: Event) {
    under = 0;
    if (crop !== "stage") return;
    const img = event.currentTarget as HTMLImageElement;
    const canvas = document.createElement("canvas");
    canvas.width = img.naturalWidth;
    canvas.height = img.naturalHeight;
    const draw = canvas.getContext("2d");
    if (!draw || !canvas.width || !canvas.height) return;
    draw.drawImage(img, 0, 0);
    const { data } = draw.getImageData(0, 0, canvas.width, canvas.height);
    // The last pixel that shows, reading from the end.
    for (let i = data.length - 1; i >= 0; i -= 4) {
      if (data[i] > 32) {
        under = (canvas.height - 1 - Math.floor(i / 4 / canvas.width)) / canvas.height;
        return;
      }
    }
  }
</script>

<span class="look {crop}" style:width="{size}px" style:height="{height}px">
  <img
    src={look.src}
    alt=""
    width={look.width * scale}
    height={look.height * scale}
    style:translate={under ? `0 ${under * look.height * scale}px` : null}
    onload={measure}
    draggable="false"
  />
</span>

<style>
  .look {
    display: flex;
    flex: none;
    justify-content: center;
    overflow: hidden;
  }

  .fit {
    max-width: 100%;
  }

  .fit img {
    width: 100%;
    height: 100%;
    object-fit: contain;
    object-position: center bottom;
  }

  .whole,
  .stage {
    align-items: flex-end;
  }

  /* The head a little below the top, so a round frame doesn't cut it. */
  .bust {
    align-items: flex-start;
    padding-top: 8%;
  }

  img {
    flex: none;
    max-width: none;
    image-rendering: pixelated;
    -webkit-user-drag: none;
    user-select: none;
  }
</style>
