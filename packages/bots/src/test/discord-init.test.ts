import type { Client, TextChannel } from "discord.js"
import { describe, expect, test, vi } from "vitest"

import {
  onStreamOnline,
  STREAM_ANNOUNCEMENT_COOLDOWN_MS,
} from "../discord/init.js"

function createClient(send: TextChannel["send"]): Client {
  const announcementsChannelId = "announcements"
  const channel = {
    isTextBased: () => true,
    send,
  }

  return {
    channels: {
      cache: new Map([[announcementsChannelId, channel]]),
    },
  } as unknown as Client
}

describe("Discord stream announcements", () => {
  test("skips duplicate stream announcements during the cooldown window", async () => {
    let now = 1000
    const send = vi.fn(() =>
      Promise.resolve(undefined),
    ) as unknown as TextChannel["send"]
    const handler = onStreamOnline(
      "announcements",
      createClient(send),
      "stream-role",
      () => now,
    )

    await handler("First title")
    await handler("Duplicate title")
    now += STREAM_ANNOUNCEMENT_COOLDOWN_MS
    await handler("Second title")

    expect(send).toHaveBeenCalledTimes(2)
    expect(send).toHaveBeenNthCalledWith(
      1,
      "<@&stream-role> Adam just went live! <https://twitch.tv/AdamLearnsLive>\n\nTitle: First title",
    )
    expect(send).toHaveBeenNthCalledWith(
      2,
      "<@&stream-role> Adam just went live! <https://twitch.tv/AdamLearnsLive>\n\nTitle: Second title",
    )
  })
})
