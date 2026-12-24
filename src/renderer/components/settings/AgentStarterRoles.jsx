import React from 'react'
import {useRendererTranslation} from '../../i18n/use-renderer-translation.mjs'
import FieldRow from '../ui/FieldRow.jsx'
import { SETTINGS_BUTTON } from './settings-controls.mjs'

// Opened from Add role: two settings rows, a blank role and the starter templates.
export default function AgentStarterRoles({id,starters=[],onBlank,onChoose}) {
  const {t}=useRendererTranslation(['core','settings'])
  const starterLabelId=`${id||'agent-starter-roles'}-templates`
  return <div id={id} className="mb-2.5 overflow-hidden rounded-lg bg-surface-panel/55 px-4" data-ui="agent-starter-roles">
    <div className="-mt-px">
      <FieldRow
        label={t('settings:blocks.moaAgents.roles.blankRole',{defaultValue:'Blank role'})}
        description={t('settings:blocks.moaAgents.roles.blankRoleDescription',{defaultValue:'Start with empty fields.'})}
      >
        <button type="button" onClick={onBlank} className={SETTINGS_BUTTON} data-ui="agent-blank-role">
          {t('settings:blocks.moaAgents.roles.create',{defaultValue:'Create'})}
        </button>
      </FieldRow>
      {starters.length>0?<FieldRow
        label={<span id={starterLabelId}>{t('core:agentSetup.starter',{defaultValue:'Start from a template'})}</span>}
        description={t('settings:blocks.moaAgents.roles.starterDescription',{defaultValue:'A prefilled role you can adjust before adding it.'})}
      >
        <div role="group" aria-labelledby={starterLabelId} className="flex items-center gap-2">
          {starters.map(({template,key,fallback})=>{
            const name=t(`core:agentSetup.${key}`,{defaultValue:fallback})
            return <button type="button" key={template.id} onClick={()=>onChoose({...template,defaultName:name})} className={SETTINGS_BUTTON}>{name}</button>
          })}
        </div>
      </FieldRow>:null}
    </div>
  </div>
}
