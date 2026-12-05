// User settings › Preferences, under Language: your own notifications in this workspace: one switch for notifications
// on this device (push where the browser and server can, else while Linedesk is open; it asks for the browser's
// permission itself) and setup emails. Call emails (also for assigned calls) are set in one place for the whole team, Assistant ›
// Email notifications (CallEmails.tsx); the line under the switches links there.
import type { NotificationSettingsData } from '@linedesk/actions'
import { T, useT } from '@linedesk/i18n/react'
import { type ReactNode, useEffect, useState } from 'react'
import { brandName } from '../brand.ts'
import { i18n } from '../i18n/index.tsx'
import { isDesktopApp } from '../native/desktop/bridge.ts'
import { nativePlatform } from '../native/mobile/platform.ts'
import { registerNativePush } from '../native/mobile/push.ts'
import { currentEndpoint, pushSupport, subscribeThisBrowser, thisDeviceId } from '../push.ts'
import {
  browserNotificationsSupported,
  setNotificationSettings,
  useNotificationQuery,
} from '../shell/useCallNotifications.ts'
import { useWorkspaces } from '../shell/WorkspaceSwitcher.tsx'
import { useRun } from '../store.tsx'
import { changedByLabel } from '../team/team-model.ts'
import { appLink } from '../ui/AppLink.tsx'
import { Switch } from '../ui/controls.tsx'
import { LearnMore } from '../ui/form.tsx'
import { Loading } from '../ui/LoadStates.tsx'
import { SettingRow, SkeletonSettingRows } from '../ui/SettingRow.tsx'
import { permissionText, useNotificationPermission } from './notificationPermission.ts'

/** Where call emails are set for the whole team: Assistant › Email notifications (the first assistant's). */
export const WHO_HEARS_HASH = '#assistant/emails'

/** The line that sends to Email notifications, the one place for call emails. */
export const WhoHearsLine = () => <T k="account.notify.oneplace" values={{ link: appLink(WHO_HEARS_HASH) }} />

const blockedText = () => i18n().t('account.notify.blocked')

/** Whether this server can push here: to this browser (Web Push key), or in the app to this kind of phone. */
const serverPushes = (push: Pick<NotificationSettingsData['push'], 'publicKey' | 'native'>) => {
  const platform = nativePlatform()
  return platform ? push.native?.[platform] === true : !!push.publicKey
}

/** Why push cannot be turned on here, or null when it can. */
export function pushBlocker(push: Pick<NotificationSettingsData['push'], 'publicKey' | 'native'>): string | null {
  const support = pushSupport()
  if (support === 'ios-needs-install') return i18n().t('account.notify.iosInstall', { brand: brandName() })
  if (support === 'unsupported') return i18n().t('account.notify.pushUnsupported')
  if (!serverPushes(push)) return i18n().t('account.notify.pushNotSetUp')
  return null
}

/** Whether this browser gets pushes in this workspace: its device id is among the member's. */
export function useThisDevice(devices: readonly string[]) {
  // Read once; subscribing here sets it (setId).
  const [id, setId] = useState<string | null>(null)
  useEffect(() => {
    let live = true
    void thisDeviceId()
      .catch(() => null)
      .then(found => live && setId(found))
    return () => {
      live = false
    }
  }, [])
  return { id, on: id !== null && devices.includes(id), setId }
}

/**
 * Asks the browser for permission and subscribes it for pushes in this workspace (push.subscribe through the
 * outbox); the settings show the device at once. `note`: why it did not work, null when it did.
 */
export async function turnOnPush(
  settings: NotificationSettingsData,
  run: (name: string, input: object) => unknown,
): Promise<{ id: string | null; note: string | null }> {
  const blocked = pushBlocker(settings.push)
  if (blocked) return { id: null, note: blocked }
  try {
    if (nativePlatform()) {
      // The app: Apple's or Google's device token (native/mobile/push.ts), registered like a browser's subscription.
      const device = await registerNativePush(i18n().t('account.notify.callsChannel'))
      if (device === 'denied') return { id: null, note: blockedText() }
      const id = await thisDeviceId()
      if (id)
        setNotificationSettings({
          ...settings,
          push: { ...settings.push, devices: [...settings.push.devices.filter(d => d !== id), id] },
        })
      void run('push.registerDevice', device)
      return { id, note: null }
    }
    const subscription = await subscribeThisBrowser(settings.push.publicKey!)
    if (subscription === 'denied') return { id: null, note: blockedText() }
    const id = await thisDeviceId()
    if (id)
      setNotificationSettings({
        ...settings,
        push: { ...settings.push, devices: [...settings.push.devices.filter(d => d !== id), id] },
      })
    void run('push.subscribe', subscription)
    return { id, note: null }
  } catch (e) {
    return {
      id: null,
      note: i18n().t('account.notify.pushFailed', { reason: e instanceof Error ? e.message : String(e) }),
    }
  }
}

/** Stops pushes to this browser in this workspace; the settings drop the device at once. */
export async function turnOffPush(
  settings: NotificationSettingsData,
  deviceId: string | null,
  run: (name: string, input: object) => unknown,
) {
  const endpoint = await currentEndpoint()
  setNotificationSettings({
    ...settings,
    push: { ...settings.push, devices: settings.push.devices.filter(d => d !== deviceId) },
  })
  if (endpoint) void run('push.unsubscribe', { endpoint })
}

/** Sets the member's own in-tab setting (the fallback where push cannot work); applies at once, saved through the outbox. */
function setOwnBrowser(settings: NotificationSettingsData, on: boolean, run: (name: string, input: object) => unknown) {
  setNotificationSettings({
    ...settings,
    own: { ...settings.own, browser: on },
    effective: { ...settings.effective, browser: on },
  })
  void run('notifications.update', { browser: on })
}

/**
 * One switch for "notify me about new calls on this device". Where push works, on means this browser is subscribed
 * (notifications even when Linedesk is closed); where it cannot (no VAPID keys, a browser without push), it falls
 * back to notifications while Linedesk is open (the member's `browser` setting). Turning it on asks the browser for
 * permission itself; `note` says what the switch does here, or why it cannot be turned on.
 */
export function useDeviceNotifications(settings: NotificationSettingsData) {
  const t = useT()
  const run = useRun()
  const device = useThisDevice(settings.push.devices)
  const [permission, askPermission] = useNotificationPermission()
  const [busyNote, setBusyNote] = useState<string | null>(null)
  const viaPush = pushBlocker(settings.push) === null
  const granted = permission === 'granted'
  const on = granted && (viaPush ? device.on : settings.effective.browser)
  const unavailable = permission === 'denied' || permission === 'unsupported' || permission === 'ios-needs-install'

  async function set(next: boolean) {
    setBusyNote(null)
    if (!next) {
      if (viaPush) await turnOffPush(settings, device.id, run)
      else setOwnBrowser(settings, false, run)
      return
    }
    await askPermission()
    // The app asks the phone itself when it registers (turnOnPush); a browser has answered by now.
    if (!nativePlatform() && (!browserNotificationsSupported() || Notification.permission !== 'granted')) return
    if (!viaPush) return setOwnBrowser(settings, true, run)
    // Registering with the browser's push service can take a while the first time.
    setBusyNote(t('account.notify.turningOn'))
    const result = await turnOnPush(settings, run)
    setBusyNote(result.note)
    if (result.id) device.setId(result.id)
  }

  const fallback = isDesktopApp()
    ? t('account.notify.desktopApp', { brand: brandName() })
    : pushSupport() === 'supported'
      ? t('account.notify.whileOpenNoPush', { brand: brandName() })
      : t('account.notify.whileOpenNoBrowser', { brand: brandName() })
  const note = unavailable
    ? permissionText(permission)
    : (busyNote ?? (viaPush ? t('account.notify.push', { brand: brandName() }) : fallback))
  return { on, disabled: unavailable, note, set, pushOn: viaPush && on, id: device.id }
}

/**
 * Each workspace has its own notifications; the page names none (the perWorkspace line says so to who is in several).
 * A part of Preferences (settings/account/Preferences.tsx), below Language, set off by a line.
 */
export function Notifications() {
  const t = useT()
  const query = useNotificationQuery()
  const settings = query.data ?? null
  const error = settings ? null : query.error
  if (settings) return <OwnNotifications settings={settings} />
  return (
    <div className="ac-notify">
      <Loading
        what={t('account.notify.what')}
        loading
        error={error}
        onRetry={() => void query.reload()}
        skeleton={<SkeletonSettingRows rows={2} />}
      >
        {null}
      </Loading>
      <p className="help">
        <WhoHearsLine /> <LearnMore article="notifications" />
      </p>
    </div>
  )
}

/** The settings a member keeps per workspace that NotificationSwitches changes (call emails: Email notifications). */
export type NotificationChange = {
  setupEmails?: boolean
  pushSummary?: boolean
}

/** `settings` with `change` applied, as the page shows it before the server answers. */
export function withChange(settings: NotificationSettingsData, change: NotificationChange): NotificationSettingsData {
  const { setupEmails, pushSummary } = change
  return {
    ...settings,
    ...(setupEmails === undefined ? {} : { setupEmails }),
    ...(pushSummary === undefined ? {} : { push: { ...settings.push, summary: pushSummary } }),
  }
}

/**
 * The switches of a member's notifications in one workspace: their own (User settings › Preferences) and an
 * owner's or admin's Edit dialog (Workspace settings › Team) show the same ones. `device`: the switch for this
 * device, only on the member's own page (it needs this browser's permission). `pushOn`: pushes reach the member
 * somewhere, so the one-line summary applies. `them`: the wording for someone else's settings.
 */
export function NotificationSwitches({
  settings,
  pushOn,
  device,
  them,
  pushSummaryOffOnly,
  onChange,
}: {
  settings: NotificationSettingsData
  pushOn: boolean
  device?: ReactNode
  them?: boolean
  /** The push summary can only be turned off (someone else's: what a call was about is theirs to put on a lock screen). */
  pushSummaryOffOnly?: boolean
  onChange: (change: NotificationChange) => void
}) {
  const t = useT()
  return (
    <div className="k-setrows">
      {device}
      {pushOn && (
        <SettingRow
          title={them ? t('account.notify.summaryThem') : t('account.notify.summaryMe')}
          description={them ? t('account.notify.summaryThemDescription') : t('account.notify.summaryMeDescription')}
          nested={!!device}
          control={
            <Switch
              label={them ? t('account.notify.summaryThem') : t('account.notify.summaryMe')}
              on={settings.push.summary}
              onChange={pushSummary => onChange({ pushSummary })}
              disabled={pushSummaryOffOnly && !settings.push.summary}
            />
          }
        />
      )}
      {settings.setupEmails !== null && (
        <SettingRow
          title={t('account.notify.setupEmails')}
          description={them ? t('account.notify.setupEmailsThem') : t('account.notify.setupEmailsMe')}
          control={
            <Switch
              label={t('account.notify.setupEmails')}
              on={settings.setupEmails}
              onChange={setupEmails => onChange({ setupEmails })}
            />
          }
        />
      )}
    </div>
  )
}

function OwnNotifications({ settings }: { settings: NotificationSettingsData }) {
  const t = useT()
  const run = useRun()
  const device = useDeviceNotifications(settings)
  // Someone in several workspaces changes another's notifications there.
  const several = (useWorkspaces()?.length ?? 1) > 1

  /** Applies at once on this page and in the browser-notification hook; the server gets it through the outbox. */
  function change(next: NotificationChange) {
    setNotificationSettings({ ...withChange(settings, next), changedBy: null })
    void run('notifications.update', next)
  }

  return (
    <div className="ac-notify">
      {/* No sentence above the switches repeating what they say (UI cleanup S8): the switches are the summary. */}
      <NotificationSwitches
        settings={settings}
        pushOn={device.pushOn}
        onChange={change}
        device={
          <SettingRow
            title={t('account.notify.thisDevice')}
            description={device.note}
            dimmed={device.disabled}
            control={
              <Switch
                label={t('account.notify.thisDevice')}
                on={device.on}
                onChange={on => void device.set(on)}
                disabled={device.disabled}
              />
            }
          />
        }
      />
      {settings.changedBy && <p className="help">{changedByLabel(settings.changedBy)}</p>}
      {several && <p className="help">{t('account.notify.perWorkspace')}</p>}
      <p className="help">
        <WhoHearsLine /> <LearnMore article="notifications" />
      </p>
    </div>
  )
}
