/*******************************************************
 * SWADE Immersive Macros (SWIM) proudly presents:
 * The Shape Changer Macro.
 * This macro tries to handle everything relevant to the
 * Shape Change power in SWADE. It is in early stages,
 * so bugs may occur. Please create a ticket on the
 * gitHub if you find any problems with it:
 * https://github.com/SalieriC/SWADE-Immersive-Macros/issues/new
 * 
 * The Macro natively supports Sound Effects and if you
 * are using the Sequencer module by Wasp 
 * (https://foundryvtt.com/packages/sequencer), you can
 * also play a visual effect. SFX and VFX are configured
 * in the module settings of SWIM.
 * 
 * v. 2.6.0 (Warp Gate no longer required; the form actor is created as the
 * caster's type, caster state/effects/items are carried over and back,
 * see shape_changer_gm below) - v14 / SWADE 6 version
 * By SalieriC
 ******************************************************/

import * as SWIM from '../constants.js'
import { execute_as_gm } from '../helpers/socket_helper.js'
import { ActorPickerApp, picker_entry, rank_of_actor } from '../helpers/actor_picker.js'
import { spawn_token, dismiss_token, wait_for_placeable } from '../helpers/token_spawn.js'

export async function shape_changer_script(data) {
    //const { speaker, _, __, token } = await swim.get_macro_variables()
    const {speaker, character, _, token, item} = await swim.get_data_variables(data, false)
    if (!token || canvas.tokens.controlled.length > 1) {
        ui.notifications.error(game.i18n.localize("SWIM.notification-selectSingleToken"));
        return;
    }
    const actor = token.actor;

    const mainFolder = game.folders.getName("[SWIM] Shape Changing");
    if (!mainFolder) {
        ui.notifications.error("Please import and set up the '[SWIM] Shape Change Presets' folder from the compendium first.");
        return;
    }

    //Set div class based on enabled official module:
    const officialClass = await swim.get_official_class()

    if (!game.folders.getName("Shape Change Presets")) {
        ui.notifications.error("Please import and set up the '[SWIM] Shape Change Presets' folder from the compendium first.");
        return;
    }
    let totalContent = swim.get_folder_content("Shape Change Presets").filter(item => item.testUserPermission(game.user, "LIMITED"));
    totalContent.sort(function (a, b) {
        let textA = a.name.toUpperCase()
        let textB = b.name.toUpperCase()
        return (textA < textB) ? -1 : (textA > textB) ? 1 : 0
    });
    totalContent.sort(function (a, b) {
        let textA = a.system.stats.size
        let textB = b.system.stats.size
        return (textA < textB) ? -1 : (textA > textB) ? 1 : 0
    });

    async function main() {
        // Rank rule: the size of a form is limited by the rank of the caster (see rank_for_size()). Forms above it are shown greyed out;
        // the GM can still pick them, and the setting 'ignoreShapeChangeSizeRule' lifts the limit for everybody.
        const ignoreRank = game.settings.get("swim", "ignoreShapeChangeSizeRule") === true
        const entries = totalContent.map(each => picker_entry(each))

        if (!entries.length) {
            // Nothing to choose from: tell the player what the GM has to set up instead of showing an empty list.
            ui.notifications.error(game.i18n.localize("SWIM.notification.noShapeChangePresets"), { permanent: true })
            return
        }

        const result = await ActorPickerApp.prompt({
            title: 'Shape Change',
            intro: game.i18n.localize("SWIM.shapeChanger.intro"),
            caster: { name: token.name, img: token.document.texture.src, rankIdx: ignoreRank ? 4 : rank_of_actor(game.actors.get(actor.getFlag('swim', 'scOwner')) ?? actor) },
            entries,
            enforceRank: !game.settings.get("swim", "ignoreShapeChangeSizeRule"), //Respecting the SWIM setting by inverting it.
            isGM: game.user.isGM,
            confirmLabel: game.i18n.localize("SWIM.shapeChanger.confirm"),
            confirmIcon: 'fas fa-paw',
            revert: { label: game.i18n.localize("SWIM.shapeChanger.revert"), icon: 'fas fa-user-alt' },
            extras: [{ type: 'checkbox', id: 'raise', label: game.i18n.localize("SWIM.summoner.raise") }],
        })
        if (!result) { return }

        if (result.action === 'revert') {
            const ownerActorID = actor.getFlag('swim', 'scOwner')
            await execute_as_gm("shapeChanger", {
                type: "revert", //or "change"
                actorID: actor.id,
                tokenID: token.id,
                ownerActorID: ownerActorID,
                userID: game.user.id,
                sceneID: game.scenes.current._id
            })
            return
        }

        // Can't send documents (like actors) via the event system, so send the IDs instead, getting the documents in the GM code.
        await execute_as_gm("shapeChanger", {
            type: "change", //or "revert"
            raise: result.values.raise === true,
            actorID: actor.id,
            scID: result.id,
            tokenID: token.id,
            userID: game.user.id,
            sceneID: game.scenes.current._id
        })
    }
    main();
}


// ============================================================================
// GM side
// ----------------------------------------------------------------------------
// How a form works (v2.6.0, v14 / SWADE 6 version):
//  - The caster ("owner") is never modified while in a form, except when the form ends. For an unlinked token the base actor is
//    the owner and the token's own state (delta + token data) is stored on the form.
//  - The form is a new world actor created DIRECTLY as the caster's type (never switched afterwards: switching the type of an
//    existing actor throws on the other clients in v11 and needs a ForcedReplacement of `system` in v14, both avoided this way).
//  - From the caster: Smarts, Spirit (+ linked skills), Edges, Hindrances, Powers, abilities, all Power Point pools, advances, base
//    Wounds/Fatigue/Bennies maxima and their current values. From the form: Agility, Strength, Vigor (+ linked skills), Size, Pace,
//    derived stats, the form's own items. Gear of the caster is not carried over.
//  - The caster's actor-level Active Effects (conditions, maintained powers, ...) are MOVED to the form and back. SWIM's own
//    cancel/SFX hooks ignore those moves (option `swimShapeChange`); `flags.swim.targets` of every effect in the scene is remapped
//    from the old token id to the new one, so maintained powers still end properly.
//  - Everything that comes with the form is flagged `flags.swim.scNative`, everything copied from the caster `flags.swim.scCaster`.
//    On revert only what is neither (effects, items gained while in the form) goes back to the caster.
// ============================================================================

const SUPPRESS = { swimShapeChange: true } // Read by SWIM's deleteActiveEffect/SFX hooks (they skip these effect moves).
const SC_SKILL_ATTRIBUTES = ['smarts', 'spirit']
const SC_ITEM_TYPES = ['edge', 'hindrance', 'power', 'ability', 'action', 'ancestry'] // SWADE 6: Ancestry is an item type of its own
// Effects of the caster's Edges/Hindrances/abilities that change what the FORM provides are switched off on the form (e.g. Elderly: Strength, Vigor, Pace).
const FORM_OWNED_KEY = /^system\.attributes\.(agility|strength|vigor)\./
const FORM_OWNED_PACE_KEY = /^system\.pace(\.|$)/ // SWADE 6: `system.pace` (+ `.running.die/.mod`), formerly `system.stats.speed.*`

const norm = (s) => String(s ?? '').trim().toLowerCase()
const flag_of = (doc, key) => foundry.utils.getProperty(doc, `flags.swim.${key}`)
// Effect DATA (toObject) of v14 keeps the changes in `system.changes`; older data in `changes`.
const effect_changes = (effect) => effect.system?.changes ?? effect.changes ?? []
function set_effect_changes(effect, list) {
    if (Array.isArray(effect.system?.changes)) { effect.system.changes = list }
    else if (Array.isArray(effect.changes)) { effect.changes = list }
}
const copy_over = (target, key, value) => { if (value !== undefined) { target[key] = foundry.utils.deepClone(value) } }

export async function shape_changer_gm(data) {
    const sceneID = data.sceneID
    if (sceneID != game.scenes.current._id) {
        const user = game.users.get(data.userID)
        const scene = game.scenes.get(sceneID)
        ui.notifications.warn(game.i18n.format("SWIM.notification.shapeChangeOnOtherScene", {
            userName: user?.name ?? data.userID,
            sceneName: scene?.name ?? sceneID
        }), { permanent: true })
        return
    }
    const token = canvas.tokens.get(data.tokenID)
    if (!token?.actor) {
        console.error("SWIM | Shape Changer: token or its actor not found.", data)
        ui.notifications.error(game.i18n.localize("SWIM.notification.generalErrorMsg"))
        return
    }
    const mainFolder = game.folders.getName("[SWIM] Shape Changing");
    if (!mainFolder) {
        ui.notifications.error("Please import and set up the '[SWIM] Shape Change Presets' folder from the compendium first.");
        return;
    }
    const ctx = { userID: data.userID, scene: token.document.parent, mainFolder }
    try {
        if (data.type === "change") {
            await change_form(token, data, ctx)
        } else if (data.type === "revert") {
            await revert_form(token, ctx)
        } else {
            console.error("Invalid shape change request from player.")
        }
    } catch (err) {
        console.error("SWIM | Shape Changer failed", err)
        ui.notifications.error(game.i18n.localize("SWIM.notification.generalErrorMsg"))
    }
}

// ----------------------------------------------------------------------------
// Change
// ----------------------------------------------------------------------------
async function change_form(token, data, ctx) {
    const raise = data.raise === true
    const preset = swim.get_folder_content("Shape Change Presets").find(a => a.id === data.scID)
    if (!preset) {
        console.error(`SWIM | Shape Changer: preset ${data.scID} not found.`)
        ui.notifications.error(game.i18n.localize("SWIM.notification.generalErrorMsg"))
        return
    }

    let current = token.actor           // the actor the token has right now: the caster or the previous form
    let owner                           // the caster (holds the caster's identity and state)
    let previousForm = null
    const ownerID = current.getFlag('swim', 'scOwner')
    if (ownerID) {
        if (current.getFlag('swim', 'scUnlinked')) {
            // An unlinked caster in a form: bring the original token back first (without the show), then change from that.
            token = await revert_form(token, ctx, { silent: true })
            if (!token) { return }
            current = token.actor
            owner = current
        } else {
            owner = game.actors.get(ownerID)
            if (!owner) {
                console.error(`SWIM | Shape Changer: original actor ${ownerID} not found.`)
                ui.notifications.error(game.i18n.localize("SWIM.notification.generalErrorMsg"))
                return
            }
            // Take over everything that happened in the form (wounds, bennies, new Edges ...), the new form is then built from the caster.
            await sync_values_and_items(owner, current)
            previousForm = current
        }
    } else {
        owner = current
    }
    const unlinkedCaster = !previousForm && token.document.actorLink === false

    const copy = await build_form(owner, preset, {
        raise, token, mainFolder: ctx.mainFolder,
        ownerID: unlinkedCaster ? token.document.actorId : owner.id,
        unlinked: unlinkedCaster
    })

    await update_linked_actor(ctx.userID, copy.id, current.id)
    await replace_token(token, copy, {
        beforeDismiss: async (newToken) => {
            // Effects are moved after the new token exists (so effects that change the token, e.g. Invisibility, apply to it).
            await move_effects(current, copy, { deleteSource: !unlinkedCaster, combatants: { from: token.combatant?.id, to: newToken.combatant?.id } })
            await remap_token_ids(ctx.scene, token.id, newToken.id)
        }
    })
    if (previousForm) { await delete_form_actor(previousForm) }
}

/**
 * Creates the form actor. See the header comment for what comes from where.
 * @returns {Promise<Actor>}
 */
async function build_form(owner, preset, { raise, token, mainFolder, ownerID, unlinked }) {
    const src = owner._source.system // base values of the caster, without effects (they are moved to the form and apply again there)
    const data = preset.toObject()
    delete data._id
    data.type = owner.type // NEVER switched afterwards, see header comment.
    data.folder = mainFolder.id
    data.name = `${preset.name} (${owner.name})`
    data.ownership = foundry.utils.deepClone(owner.ownership)
    data.flags = data.flags ?? {}
    foundry.utils.setProperty(data, 'flags.swim.scOwner', ownerID)
    if (unlinked) {
        const tokenData = token.document.toObject()
        for (const key of ["_id", "x", "y", "actorId", "actorLink", "delta", "actorData"]) { delete tokenData[key] }
        const delta = token.document.delta?.toObject?.() ?? null
        if (delta) { delete delta._id; delta.effects = [] } // the effects travel with the form
        foundry.utils.setProperty(data, 'flags.swim.scUnlinked', { token: tokenData, delta })
    }
    const sheetClass = foundry.utils.getProperty(owner, 'flags.core.sheetClass')
    if (sheetClass) { foundry.utils.setProperty(data, 'flags.core.sheetClass', sheetClass) }
    else if (data.flags.core) { delete data.flags.core.sheetClass }

    // --- system data ---
    const sys = data.system
    if (data.type === 'character') { delete sys.wildcard } // characters are always Wild Cards, the field only exists on NPCs
    else { sys.wildcard = src.wildcard ?? owner.system.wildcard }
    for (const attr of SC_SKILL_ATTRIBUTES) {
        sys.attributes[attr].die = foundry.utils.deepClone(src.attributes[attr].die)
        sys.attributes[attr]['wild-die'] = foundry.utils.deepClone(src.attributes[attr]['wild-die'])
    }
    sys.attributes.smarts.animal = src.attributes.smarts.animal
    sys.attributes.spirit.unShakeBonus = src.attributes.spirit.unShakeBonus
    if (raise) { // a raise: Strength and Vigor one die type higher (SWADE bounds everything above d12 into d12+x)
        for (const attr of ['strength', 'vigor']) {
            sys.attributes[attr].die.sides = (Number(sys.attributes[attr].die.sides) || 4) + 2
        }
    }
    copy_over(sys, 'wounds', src.wounds)       // incl. max: no extra Wounds of the form (Large, Resilient ...)
    copy_over(sys, 'fatigue', src.fatigue)
    copy_over(sys, 'bennies', src.bennies)
    copy_over(sys, 'woundsOrFatigue', src.woundsOrFatigue)
    copy_over(sys.details, 'conviction', src.details?.conviction)
    sys.details.archetype = `Shape Changed ${owner.name}`
    copy_over(sys, 'advances', src.advances)
    copy_over(sys, 'initiative', src.initiative)
    copy_over(sys, 'powerPoints', src.powerPoints) // the form's own pools are dropped, the caster keeps his own
    // (`system.status` is derived from the statuses in SWADE 6: nothing to copy, the status effects travel with the effects.)
    sys.additionalStats = foundry.utils.mergeObject(sys.additionalStats ?? {}, foundry.utils.deepClone(src.additionalStats ?? {}), { inplace: false })

    // --- the form's own effects/items ---
    // The form gets no extra Wounds: remove every change of `system.wounds.max` from effects the form brings along, wherever they are stored.
    const strip_wounds = (effects) => {
        for (const effect of effects ?? []) {
            set_effect_changes(effect, effect_changes(effect).filter(c => c.key !== 'system.wounds.max'))
            foundry.utils.setProperty(effect, 'flags.swim.scNative', true)
        }
    }
    strip_wounds(data.effects)

    const casterItems = owner.items.filter(i => SC_ITEM_TYPES.includes(i.type) || (i.type === 'skill' && SC_SKILL_ATTRIBUTES.includes(i.system.attribute)))
    const casterEdgeHindrance = casterItems.filter(i => ['edge', 'hindrance'].includes(i.type))
    const casterNames = new Set(casterEdgeHindrance.map(i => `${i.type}:${norm(i.name)}`))
    const casterSwids = new Set(casterEdgeHindrance.map(i => i.system.swid).filter(s => s && s !== 'no-swid-found').map(s => `${s}`))
    const casterHasAncestry = casterItems.some(i => i.type === 'ancestry')
    const casterHasArchetype = casterItems.some(i => i.type === 'ability' && i.system.subtype === 'archetype')
    data.items = (data.items ?? []).filter(i => {
        if (i.type === 'skill' && SC_SKILL_ATTRIBUTES.includes(i.system?.attribute)) { return false } // replaced by the caster's
        if (['edge', 'hindrance'].includes(i.type)) { // the caster's Edges and Hindrances win
            if (casterNames.has(`${i.type}:${norm(i.name)}`)) { return false }
            if (i.system?.swid && casterSwids.has(`${i.system.swid}`)) { return false }
        }
        if (i.type === 'ancestry' && casterHasAncestry) { return false } // only one ancestry/archetype
        if (i.type === 'ability' && i.system?.subtype === 'archetype' && casterHasArchetype) { return false }
        if (i.type === 'action') { return false } // the actions of the caster are used, not the form's
        return true
    })
    for (const item of data.items) {
        foundry.utils.setProperty(item, 'flags.swim.scNative', true)
        strip_wounds(item.effects)
    }

    const copy = await Actor.create(data)
    if (!copy) { throw new Error("SWIM | Shape Changer: could not create the form actor.") }

    // --- the caster's items (IDs are kept so references like `powerID` stay valid; `isItemGrant` stops SWADE from granting Edge items a second time) ---
    const casterItemData = casterItems.map(i => {
        const d = i.toObject()
        foundry.utils.setProperty(d, 'flags.swim.scCaster', true)
        // Agility, Strength, Vigor (and for Hindrances Pace) are the form's: effects of the caster's items that change them stay off (Elderly ...).
        for (const effect of d.effects ?? []) {
            const keys = effect_changes(effect).map(c => String(c.key))
            if (keys.some(k => FORM_OWNED_KEY.test(k) || (d.type === 'hindrance' && FORM_OWNED_PACE_KEY.test(k)))) { effect.disabled = true }
        }
        return d
    })
    if (casterItemData.length) {
        await copy.createEmbeddedDocuments('Item', casterItemData, { keepId: true, isItemGrant: true, renderSheet: false })
    }

    // --- token settings (the form's token looks like the form, but keeps name, disposition, bars ... of the caster's token) ---
    const tdoc = token.document
    const scSize = Number(copy.system.stats.size) || 0
    const dims = token_dimensions(scSize, raise)
    const images = await preset.getTokenImages() // a random one if the preset uses Wild Card images, otherwise the only one
    const tokenImage = images[Math.floor(Math.random() * images.length)]
    await copy.update({
        "prototypeToken.actorLink": true, // the form is a world actor: its token stays linked, so its data can't get lost with the token
        "prototypeToken.bar1.attribute": tdoc.bar1?.attribute ?? null,
        "prototypeToken.bar2.attribute": tdoc.bar2?.attribute ?? null,
        "prototypeToken.disposition": tdoc.disposition,
        "prototypeToken.lockRotation": tdoc.lockRotation,
        "prototypeToken.name": tdoc.name,
        "prototypeToken.randomImg": false,
        "prototypeToken.texture.src": tokenImage,
        "prototypeToken.displayBars": tdoc.displayBars,
        "prototypeToken.displayName": tdoc.displayName,
        "prototypeToken.alpha": 1,
        "prototypeToken.width": dims.width,
        "prototypeToken.height": dims.height,
        "prototypeToken.texture.scaleX": dims.scale,
        "prototypeToken.texture.scaleY": dims.scale,
        "prototypeToken.sight.enabled": tdoc.sight?.enabled ?? false, // that the token provides vision is the caster's; range and modes stay the form's
    })
    return game.actors.get(copy.id) ?? copy
}

function token_dimensions(scSize, raise) {
    let height = 1
    let width = 1
    let scale = 1
    if (scSize <= 2 && scSize >= 0) {
        // defaults
    } else if (scSize <= 5 && scSize >= 3) {
        height = width = 2
    } else if (scSize <= 8 && scSize >= 6) {
        height = width = 4
    } else if (scSize <= 11 && scSize >= 9) {
        height = width = 8
    } else if (scSize > 11) {
        height = width = 16
    } else if (scSize === -1) {
        scale = 0.85
    } else if (scSize === -2) {
        scale = 0.75
    } else if (scSize === -3) {
        scale = 0.6
    } else if (scSize <= -4) {
        scale = 0.5
    }
    // Make the token a little larger on a raise.
    if (raise) {
        let multiplier = game.settings.get('swim', 'shapeChange-raiseScaleMultiplier')
        // Ensure that if anything goes wrong, default to same size.
        if (!multiplier || multiplier < SWIM.RAISE_SCALE_MIN || multiplier > SWIM.RAISE_SCALE_MAX) {
            multiplier = 1
        }
        scale = scale * multiplier
    }
    return { width, height, scale }
}

// ----------------------------------------------------------------------------
// Revert
// ----------------------------------------------------------------------------
/** @returns {Promise<Token|null>} the new token of the caster */
async function revert_form(token, ctx, { silent = false } = {}) {
    const form = token.actor
    const owner = game.actors.get(form.getFlag('swim', 'scOwner'))
    if (!owner) {
        console.error("SWIM | Shape Changer: the original actor of this form no longer exists.")
        ui.notifications.error(game.i18n.localize("SWIM.notification.generalErrorMsg"))
        return null
    }
    const unlinked = form.getFlag('swim', 'scUnlinked')
    await update_linked_actor(ctx.userID, owner.id, form.id)

    let newToken
    if (unlinked) {
        // The original token was unlinked: bring it back with the state it had (items, values); effects and in-form changes come afterwards.
        const updates = { ...foundry.utils.deepClone(unlinked.token), actorLink: false }
        if (unlinked.delta) { updates.delta = foundry.utils.deepClone(unlinked.delta) }
        const after = async (nt) => {
            const target = nt.actor
            await sync_values_and_items(target, form)
            await move_effects(form, target, { deleteSource: true, combatants: { from: token.combatant?.id, to: nt.combatant?.id } })
            await remap_token_ids(ctx.scene, token.id, nt.id)
        }
        try {
            newToken = await replace_token(token, owner, { silent, updates, beforeDismiss: after })
        } catch (err) {
            console.warn("SWIM | Shape Changer: could not restore the unlinked token with its saved state, restoring it without.", err)
            delete updates.delta
            newToken = await replace_token(token, owner, { silent, updates, beforeDismiss: after })
        }
    } else {
        await sync_values_and_items(owner, form)
        newToken = await replace_token(token, owner, {
            silent,
            beforeDismiss: async (nt) => {
                await move_effects(form, owner, { deleteSource: true, combatants: { from: token.combatant?.id, to: nt.combatant?.id } })
                await remap_token_ids(ctx.scene, token.id, nt.id)
            }
        })
    }
    await delete_form_actor(form)
    return newToken ?? null
}

async function delete_form_actor(form) {
    const actor = game.actors.get(form.id)
    if (!actor) { return }
    // Make sure no effect of the form cascades into SWIM's cancel-maintained-power hooks.
    const ids = actor.effects.map(e => e.id)
    if (ids.length) { await actor.deleteEmbeddedDocuments('ActiveEffect', ids, SUPPRESS) }
    await actor.delete()
}

// ----------------------------------------------------------------------------
// Carrying the caster's state over
// ----------------------------------------------------------------------------
/** Writes the shared values (wounds, fatigue, bennies, conviction, Power Points) and everything gained in the form back to `target`. */
async function sync_values_and_items(target, current) {
    const cs = current.system
    const update = {
        "system.wounds.value": cs.wounds.value,
        "system.fatigue.value": cs.fatigue.value,
        "system.bennies.value": cs.bennies.value,
        "system.details.conviction.value": cs.details.conviction.value,
        "system.details.conviction.active": cs.details.conviction.active,
    }
    for (const [key, pool] of Object.entries(cs.powerPoints ?? {})) {
        if (target.system.powerPoints?.[key]) { update[`system.powerPoints.${key}.value`] = pool.value }
    }
    await target.update(update, SUPPRESS)

    // Items that came neither with the form nor from the caster (e.g. an Edge granted by Warrior's Gift while in the form).
    const fresh = current.items.filter(i => !flag_of(i, 'scNative') && !flag_of(i, 'scCaster'))
    if (fresh.length) {
        const datas = fresh.map(i => {
            const d = i.toObject()
            if (target.items.has(d._id)) { delete d._id }
            return d
        })
        await target.createEmbeddedDocuments('Item', datas, { keepId: true, isItemGrant: true, renderSheet: false })
    }
}

/**
 * Moves the actor-level Active Effects (conditions, maintained powers, ...) that are not native to the form from one actor to another.
 * The effects are created first, then removed from the source. Both steps carry `swimShapeChange`, so SWIM's hooks don't treat the removal
 * as the end of a maintained power. SWADE resets the start time of new effects, so the original duration and start are written back.
 */
async function move_effects(from, to, { deleteSource = true, combatants = null } = {}) {
    const list = from.effects.filter(e => !flag_of(e, 'scNative'))
    if (!list.length) { return }
    const datas = list.map(e => e.toObject())
    // v14: the time an effect has been running lives in `start` (time, combat, round, turn, combatant), its length in `duration`.
    const timing = datas.map(d => ({ duration: foundry.utils.deepClone(d.duration), start: foundry.utils.deepClone(d.start) }))
    for (const d of datas) {
        if (to.effects.has(d._id)) { delete d._id }
    }
    const created = await to.createEmbeddedDocuments('ActiveEffect', datas, { keepId: true, ...SUPPRESS })
    const fixes = []
    created.forEach((e, i) => {
        const { duration, start } = timing[i]
        const fix = { _id: e.id }
        if (duration) { fix.duration = duration }
        if (start) {
            // Effects bound to a combatant (Vulnerable/Distracted) follow the combatant of the new token.
            if (combatants?.from && start.combatant === combatants.from) { start.combatant = combatants.to ?? null }
            fix.start = start
        }
        if (fix.duration || fix.start) { fixes.push(fix) }
    })
    if (fixes.length) { await to.updateEmbeddedDocuments('ActiveEffect', fixes, SUPPRESS) }
    if (deleteSource) { await from.deleteEmbeddedDocuments('ActiveEffect', list.map(e => e.id), SUPPRESS) }
}

/** Effects of the Effect Builder remember their targets (and Warrior's Gift Edges their caster) by token id: point them at the new token. */
async function remap_token_ids(scene, oldID, newID) {
    if (!scene || !oldID || !newID || oldID === newID) { return }
    const seen = new Set()
    for (const t of scene.tokens) {
        const actor = t.actor
        if (!actor || seen.has(actor.uuid)) { continue }
        seen.add(actor.uuid)
        const effectUpdates = []
        for (const e of actor.effects) {
            const targets = e.flags?.swim?.targets
            if (Array.isArray(targets) && targets.includes(oldID)) {
                effectUpdates.push({ _id: e.id, "flags.swim.targets": targets.map(id => (id === oldID ? newID : id)) })
            }
        }
        if (effectUpdates.length) { await actor.updateEmbeddedDocuments('ActiveEffect', effectUpdates, SUPPRESS) }
        const itemUpdates = []
        for (const i of actor.items) {
            if (i.flags?.swim?.warriorsGift?.casterID === oldID) {
                itemUpdates.push({ _id: i.id, "flags.swim.warriorsGift.casterID": newID })
            }
        }
        if (itemUpdates.length) { await actor.updateEmbeddedDocuments('Item', itemUpdates, SUPPRESS) }
    }
}

/** SWADE keeps the linked actor of a user in `user.character`: only follow if the old actor is the linked one (not for other tokens the user owns). */
async function update_linked_actor(userID, newActorId, oldActorId) {
    const user = game.users.get(userID)
    if (!user || user.isGM) { return } // Don't want to link actors for GMs.
    if (user.character?.id === oldActorId) { await user.update({ "character": newActorId }) }
}

// ----------------------------------------------------------------------------
// Token swap (SFX/VFX, new token, combat, morph, remove the old token)
// ----------------------------------------------------------------------------
function decimal(num, places) {
    const power = 10 ** places
    return parseInt(num * power) / power
}

/**
 * @param {Token} token                the current token
 * @param {Actor} newActor             the actor the new token is made for
 * @param {object} [options]
 * @param {object} [options.updates]   token data overrides for the new token
 * @param {boolean} [options.silent]   no SFX/VFX/morph (used for the intermediate revert of an unlinked caster)
 * @param {Function} [options.beforeDismiss]  async (newToken) => ..., runs when the new token is in place, before the old one is removed
 * @returns {Promise<Token|null>}
 */
async function replace_token(token, newActor, { updates = {}, silent = false, beforeDismiss = null } = {}) {
    if (!silent) {
        const shapeShiftSFX = game.settings.get('swim', 'shapeShiftSFX')
        if (shapeShiftSFX) { swim.play_sfx(shapeShiftSFX) }
        const shapeShiftVFX = game.settings.get('swim', 'shapeShiftVFX')
        if (shapeShiftVFX && game.modules.get("sequencer")?.active) {
            const scale = newActor.prototypeToken.texture.scaleX * newActor.prototypeToken.texture.scaleY
            const sequence = new Sequence()
                .effect()
                .file(`${shapeShiftVFX}`) //recommendation: "modules/jb2a_patreon/Library/2nd_Level/Misty_Step/MistyStep_01_Regular_Green_400x400.webm"
                .atLocation(token)
                .scale(scale)
            sequence.play()
            await swim.wait(`100`)
        }
    }
    // Spawn the new token at the position of the old one (core token creation, elevation carried over).
    const newTokenDoc = await spawn_token(newActor, token.center, {
        scene: token.document.parent,
        updates: { ...updates, elevation: token.document.elevation }
    })
    if (!newTokenDoc) { throw new Error("SWIM | Shape Changer: could not create the new token.") }
    const newToken = await wait_for_placeable(newTokenDoc)
    if (!newToken) { throw new Error("SWIM | Shape Changer: the new token did not appear.") }
    // Update combatant info if a combat exists
    if (token.combatant != null) {
        const oldCombatData = token.combatant.toObject()
        await update_combat(newToken.id, oldCombatData)
    }
    // Morph the tokens from old to new.
    await morph_tokens(token, newToken, silent)
    if (beforeDismiss) { await beforeDismiss(newToken) }
    // Remove the old token
    await dismiss_token(token)
    // For GM, need to manually set the focus; include a short delay to allow the new token to appear.
    if (game.user.isGM === true) {
        await swim.wait(`100`)
        await newToken.control()
    }
    if (!silent) { Hooks.callAll("swimShapeChanged", newToken) }
    return newToken
}

async function morph_tokens(oldToken, newToken, silent) {
    // Adjust attributes of each token so the old appears to morph into the new.
    let oldAlpha = oldToken.alpha
    let newAlpha = SWIM.ALMOST_INVISIBLE
    let oldScaleX = oldToken.document.texture.scaleX
    let oldScaleY = oldToken.document.texture.scaleY
    // The scale of the new token as it was created (calculated for the creature and the raise).
    const newScaleX = newToken.document.texture.scaleX
    const newScaleY = newToken.document.texture.scaleY
    // How much to adjust each attribute per iteration is the difference between the two, divided by the number of iterations (+1).
    const NUM_MORPHS = silent ? 0 : game.settings.get("swim", "shapeChange-numMorphs")
    const alphaAdj = decimal((newAlpha - oldAlpha) / (NUM_MORPHS + 1), 4)
    const scaleAdjX = decimal((newScaleX - oldScaleX) / (NUM_MORPHS + 1), 4)
    const scaleAdjY = decimal((newScaleY - oldScaleY) / (NUM_MORPHS + 1), 4)
    for (let i = 0; i < NUM_MORPHS; i++) {
        // A token that was removed in the meantime can't be morphed any more.
        if (!oldToken.document?.parent || !newToken.document?.parent) { break }
        // Opacity of both tokens are done in reverse (one fades in, the other out).
        oldAlpha = decimal(oldAlpha + alphaAdj, 4)
        newAlpha = decimal(newAlpha - alphaAdj, 4)
        // For scale, only change the old token.
        oldScaleX = decimal(oldScaleX + scaleAdjX, 4)
        oldScaleY = decimal(oldScaleY + scaleAdjY, 4)
        const oldUpdate = { 'alpha': oldAlpha, 'texture.scaleX': Number(oldScaleX.toFixed(10)), 'texture.scaleY': Number(oldScaleY.toFixed(10)) }
        const newUpdate = { 'alpha': newAlpha, 'texture.scaleX': Number(newScaleX.toFixed(10)), 'texture.scaleY': Number(newScaleY.toFixed(10)) }
        await oldToken.document.update(oldUpdate)
        await newToken.document.update(newUpdate)
    }
    // Final token setting (only need to do new token).
    if (newToken.document?.parent) {
        await newToken.document.update({ 'alpha': 1, 'texture.scaleX': newScaleX, 'texture.scaleY': newScaleY })
    }
}

async function update_combat(newTokenID, oldCombatData) {
    const newToken = canvas.tokens.get(newTokenID)
    await newToken.toggleCombat()
    const combatData = newToken.combatant.toObject()
    combatData.flags = oldCombatData.flags
    combatData.initiative = oldCombatData.initiative
    await newToken.combatant.update(combatData)
}
