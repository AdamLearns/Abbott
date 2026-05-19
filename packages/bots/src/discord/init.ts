import {
  Client,
  Events,
  GatewayIntentBits,
  Message,
  roleMention,
  TextChannel,
  type Interaction,
} from "discord.js"

import { emitter } from "../events/emitter.js"

import { readAllCommands, type DiscordCommand } from "./commands.js"

type ClientWithCommands = Client & { Commands: Map<string, DiscordCommand> }

export const STREAM_ANNOUNCEMENT_COOLDOWN_MS = 30 * 60 * 1000

function ensureEnvVars() {
  if (
    process.env.DISCORD_TOKEN === undefined ||
    process.env.DISCORD_STREAM_ANNOUNCEMENTS_CHANNEL_ID === undefined ||
    process.env.DISCORD_STREAM_ANNOUNCEMENTS_ROLE_ID === undefined
  ) {
    throw new Error("Missing environment variables for Discord.")
  }
}

export async function init() {
  ensureEnvVars()

  const client = new Client({
    intents: [
      GatewayIntentBits.Guilds,

      // GuildMessages is to be able to receive/delete messages. Without
      // MessageContent, we can't read the contents though.
      GatewayIntentBits.GuildMessages,

      // For banning users. This intent also requires you to manifest the
      // "Server Members Intent" on https://discord.com/developers/applications.
      // Your bot also needs a role that lets them ban users.
      GatewayIntentBits.GuildMembers,
    ],
    enforceNonce: true,
  })
  const clientWithCommands = client as ClientWithCommands

  clientWithCommands.Commands = await readAllCommands()
  clientWithCommands.once(Events.ClientReady, onClientReady(clientWithCommands))

  const announcementsChannelId = process.env
    .DISCORD_STREAM_ANNOUNCEMENTS_CHANNEL_ID as string
  const streamAnnouncementsRoleId = process.env
    .DISCORD_STREAM_ANNOUNCEMENTS_ROLE_ID as string
  emitter.onTwitchStreamLive(
    onStreamOnline(announcementsChannelId, client, streamAnnouncementsRoleId),
  )

  clientWithCommands.on(Events.MessageCreate, onMessageCreate())

  clientWithCommands.on(
    Events.InteractionCreate,
    onInteraction(clientWithCommands),
  )

  await clientWithCommands.login(process.env.DISCORD_TOKEN)
}

function onMessageCreate() {
  return async (message: Message) => {
    if (
      message.channel.isTextBased() &&
      (message.channel as TextChannel).name ==
        "posting-here-will-get-you-banned"
    ) {
      console.log(
        `Banning user ${message.author.tag} for posting in #posting-here-will-get-you-banned`,
      )
      await message.delete()

      await message.member?.ban({
        reason: "Posted in #posting-here-will-get-you-banned",
        deleteMessageSeconds: 604_800, // 7 days
      })

      console.log(`Successfully banned user ${message.author.tag}`)
    }
  }
}

function onInteraction(clientWithCommands: ClientWithCommands) {
  return async (interaction: Interaction) => {
    if (!interaction.isChatInputCommand()) return

    const command = clientWithCommands.Commands.get(interaction.commandName)

    if (!command) {
      console.error(`No command matching ${interaction.commandName} was found.`)
      return
    }

    try {
      await command.execute(interaction)
    } catch (error) {
      console.error(error)
      await (interaction.replied || interaction.deferred
        ? interaction.followUp({
            content: "There was an error while executing this command!",
            ephemeral: true,
          })
        : interaction.reply({
            content: "There was an error while executing this command!",
            ephemeral: true,
          }))
    }
  }
}

export function onStreamOnline(
  announcementsChannelId: string,
  client: Client,
  streamAnnouncementsRoleId: string,
  now = Date.now,
) {
  let lastStreamAnnouncementAt: number | undefined

  return async (title: string | null) => {
    console.log("Stream went online:", title)
    const channelId = announcementsChannelId
    const channel = client.channels.cache.get(channelId)
    if (channel === undefined) {
      console.error(`Couldn't find the ${channelId} channel.`)
      return
    }
    if (channel.isTextBased()) {
      const nowMs = now()
      if (
        lastStreamAnnouncementAt !== undefined &&
        nowMs - lastStreamAnnouncementAt < STREAM_ANNOUNCEMENT_COOLDOWN_MS
      ) {
        const secondsRemaining = Math.ceil(
          (STREAM_ANNOUNCEMENT_COOLDOWN_MS -
            (nowMs - lastStreamAnnouncementAt)) /
            1000,
        )
        console.log(
          `Skipping stream announcement because it is still on cooldown for ${secondsRemaining} second(s).`,
        )
        return
      }

      lastStreamAnnouncementAt = nowMs
      const tag = roleMention(streamAnnouncementsRoleId)
      let message = `${tag} Adam just went live! <https://twitch.tv/AdamLearnsLive>`
      if (title !== null) {
        message += `\n\nTitle: ${title}`
      }
      await (channel as TextChannel).send(message)
    }
  }
}

function onClientReady(clientWithCommands: ClientWithCommands) {
  return (readyClient: Client<true>) => {
    const allGuildNames = readyClient.guilds.cache.map((guild) => guild.name)
    const allGuildNamesString = JSON.stringify(allGuildNames)
    const botName = readyClient.user.tag
    const numCommands = clientWithCommands.Commands.size
    console.log(
      `Logged in on Discord as ${botName} to servers: ${allGuildNamesString}. Read in ${numCommands} command(s).`,
    )
  }
}
