'use strict';

const automationSection = document.getElementById('personalAutomationsSection');
const automationForm = document.getElementById('personalAutomationForm');
const automationStatus = document.getElementById('personalAutomationsStatus');
let editingAutomation = null;
let automationOptions = null;

function updatePersonalAutomationFields() {
    const fields = automationForm.elements;
    const trigger = fields.namedItem('trigger').value;
    const counted = trigger === 'order_count' || trigger === 'login_count';
    const scheduled = trigger === 'schedule';
    document.getElementById('personalAutomationThreshold').hidden = !counted;
    document.getElementById('personalAutomationSchedule').hidden = !scheduled;
    fields.namedItem('threshold').required = counted;
    fields.namedItem('time').required = scheduled;
    const list = document.getElementById('personalAutomationVariables');
    list.replaceChildren(...automationOptions.triggers[trigger].variables.map(key => {
        const button = document.createElement('button');
        button.type = 'button';
        button.textContent = `{{${key}}} — ${automationOptions.variables[key].label}`;
        button.onclick = () => {
            const text = fields.namedItem('message');
            text.setRangeText(`{{${key}}}`, text.selectionStart, text.selectionEnd, 'end');
            text.focus();
        };
        return button;
    }));
}

function resetPersonalAutomation() {
    editingAutomation = null;
    automationForm.reset();
    if (automationOptions) updatePersonalAutomationFields();
}

async function loadPersonalAutomations() {
    const list = document.getElementById('personalAutomationsList');
    try {
        if (!automationOptions) {
            automationOptions = await personalManageRequest('automation-options');
            const select = automationForm.elements.namedItem('trigger');
            select.replaceChildren(...Object.entries(automationOptions.triggers).map(([key, trigger]) => {
                const option = document.createElement('option');
                option.value = key;
                option.textContent = trigger.label;
                return option;
            }));
            document.getElementById('personalAutomationFields').disabled = false;
            updatePersonalAutomationFields();
        }
        const rules = await personalManageRequest('automations');
        list.replaceChildren(...rules.map(rule => {
            const row = document.createElement('div');
            row.className = 'row';
            const description = document.createElement('span');
            const trigger = automationOptions.triggers[rule.trigger];
            description.textContent = `${rule.name} — ${rule.enabled ? 'פעיל' : 'כבוי'} — ${trigger ? trigger.label : rule.trigger}`;
            const edit = document.createElement('button');
            edit.type = 'button';
            edit.textContent = 'עריכה';
            edit.onclick = () => {
                editingAutomation = rule.id;
                for (const key of ['name', 'trigger', 'message']) automationForm.elements.namedItem(key).value = rule[key];
                automationForm.elements.namedItem('enabled').checked = rule.enabled;
                automationForm.elements.namedItem('threshold').value = rule.threshold ?? '';
                automationForm.elements.namedItem('time').value = rule.time ?? '';
                automationForm.querySelectorAll('input[name="days"]').forEach(input => {
                    input.checked = Array.isArray(rule.days) ? rule.days.includes(Number(input.value)) : true;
                });
                updatePersonalAutomationFields();
                automationStatus.textContent = 'עריכת כלל: ' + rule.name;
            };
            const remove = document.createElement('button');
            remove.type = 'button';
            remove.textContent = 'מחיקה';
            remove.onclick = async () => {
                if (!await window.uiConfirm('למחוק את כלל ההודעות האוטומטיות?', { danger: true })) return;
                remove.disabled = true;
                try {
                    await personalManageRequest('automations/delete', { id: rule.id });
                    if (editingAutomation === rule.id) resetPersonalAutomation();
                    await loadPersonalAutomations();
                } catch (error) {
                    console.error('Unable to delete automation:', error);
                    automationStatus.textContent = 'מחיקת הכלל נכשלה.';
                    remove.disabled = false;
                }
            };
            row.append(description, edit, remove);
            return row;
        }));
        automationStatus.textContent = rules.length ? '' : 'אין כללי הודעות אוטומטיות.';
    } catch (error) {
        console.error('Unable to load automations:', error);
        automationStatus.textContent = 'טעינת הכללים נכשלה. סגרו ופתחו את הסעיף כדי לנסות שוב.';
    }
}

automationSection.addEventListener('toggle', () => {
    if (automationSection.open) loadPersonalAutomations();
});
automationForm.elements.namedItem('trigger').addEventListener('change', updatePersonalAutomationFields);
document.getElementById('personalAutomationCancel').addEventListener('click', () => {
    resetPersonalAutomation();
    automationStatus.textContent = '';
});
automationForm.addEventListener('submit', async event => {
    event.preventDefault();
    const fields = automationForm.elements;
    const button = automationForm.querySelector('button[type="submit"]');
    button.disabled = true;
    try {
        await personalManageRequest('automations/save', {
            id: editingAutomation, name: fields.namedItem('name').value,
            trigger: fields.namedItem('trigger').value, message: fields.namedItem('message').value,
            enabled: fields.namedItem('enabled').checked,
            threshold: fields.namedItem('threshold').value === '' ? null : Number(fields.namedItem('threshold').value),
            time: fields.namedItem('time').value,
            days: Array.from(automationForm.querySelectorAll('input[name="days"]:checked'), input => Number(input.value))
        });
        resetPersonalAutomation();
        await loadPersonalAutomations();
    } catch (error) {
        console.error('Unable to save automation:', error);
        automationStatus.textContent = 'שמירת הכלל נכשלה. ודאו שהטקסט והמשתנים תקינים.';
    } finally {
        button.disabled = false;
    }
});
