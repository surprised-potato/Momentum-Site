let sequencingProjectName, sequencesOverviewTbody, unsequencedTasksList, sequenceEditModal, 
    sequenceModalClose, sequenceModalTitle, sequenceEditForm, editingTaskIdInput, 
    sequenceAvailableTbody, sequencePredecessorsTbody, sequenceSuccessorsTbody, sequenceSearchInput;

let currentSequencePredecessors = new Map();
let currentSequenceSuccessors = new Map();
let currentSequenceTasks = [];

const openSequenceEditModal = () => sequenceEditModal.style.display = 'block';
const closeSequenceEditModal = () => sequenceEditModal.style.display = 'none';

const displayUnsequencedTasks = async (allTasks, allLinks) => {
    const sequencedIds = new Set();
    allLinks.forEach(link => {
        sequencedIds.add(link.predecessorId);
        sequencedIds.add(link.successorId);
    });

    unsequencedTasksList.innerHTML = '';
    const unsequencedTasks = allTasks.filter(task => !sequencedIds.has(task.uniqueId));
    
    if (unsequencedTasks.length === 0) {
        unsequencedTasksList.innerHTML = '<li>All tasks are sequenced!</li>';
    } else {
        unsequencedTasks.forEach(task => {
            const li = document.createElement('li');
            li.textContent = task.displayName;
            li.dataset.id = task.uniqueId;
            li.style.cursor = 'pointer';
            unsequencedTasksList.appendChild(li);
        });
    }
};

const displaySequencesOverview = async () => {
    let allTasks = await getAllProjectTasks(currentSequencingProjectId); 
    
    // Robust ID handling
    let queryIds = [currentSequencingProjectId];
    if (typeof currentSequencingProjectId === 'string' && /^\d+$/.test(currentSequencingProjectId)) {
        queryIds.push(parseInt(currentSequencingProjectId));
    } else if (typeof currentSequencingProjectId === 'number') {
        queryIds.push(String(currentSequencingProjectId));
    }
    const allLinks = await db.tasks.where('projectId').anyOf(queryIds).toArray();
    const pertData = await getPertCpmData(currentSequencingProjectId, true);

    const taskMap = new Map(allTasks.map(t => [t.uniqueId, { ...t, predecessors: [], successors: [] }]));
    taskMap.set('PROJECT_START', { uniqueId: 'PROJECT_START', displayName: '-- Project Start --', successors: [], predecessors: [] });
    taskMap.set('PROJECT_END', { uniqueId: 'PROJECT_END', displayName: '-- Project End --', predecessors: [], successors: [] });

    const subtaskParentMap = new Map();
allTasks.forEach(task => {
    if (task.type === 'subquantity') {
        const parentId = `qty-${task.quantityId}`;
        if (!subtaskParentMap.has(parentId)) subtaskParentMap.set(parentId, []);
        subtaskParentMap.get(parentId).push(task.uniqueId);
    }
});

allLinks.forEach(link => {
    const predecessors = subtaskParentMap.get(link.predecessorId) || [link.predecessorId];
    const successors = subtaskParentMap.get(link.successorId) || [link.successorId];

    for (const predId of predecessors) {
        for (const succId of successors) {
            const predTask = taskMap.get(predId);
            const succTask = taskMap.get(succId);
            if (predTask && succTask) {
                const type = link.type || 'FS';
                succTask.predecessors.push(`${predTask.displayName} (${type})`);
                predTask.successors.push(`${succTask.displayName} (${type})`);
            }
        }
    }
});
    
    displayUnsequencedTasks(allTasks, allLinks);

    sequencesOverviewTbody.innerHTML = '';
    if (allTasks.length === 0) {
        sequencesOverviewTbody.innerHTML = '<tr><td colspan="4">No tasks exist for this project.</td></tr>';
        return;
    }

    const sortBy = document.getElementById('sequence-sort').value;
    if (pertData && pertData.tasks) {
        const esMap = new Map(Array.from(pertData.tasks.values()).map(task => [task.id, task.es]));
        const startTaskIds = new Set(allLinks.filter(l => l.predecessorId === 'PROJECT_START').map(l => l.successorId));
        
        allTasks.sort((a, b) => {
            if (sortBy === 'name') return a.displayName.localeCompare(b.displayName);
            
            const aIsStart = startTaskIds.has(a.uniqueId);
            const bIsStart = startTaskIds.has(b.uniqueId);
            if (aIsStart && !bIsStart) return -1;
            if (bIsStart && !aIsStart) return 1;
            
            const taskA_es = esMap.get(a.uniqueId) || Infinity;
            const taskB_es = esMap.get(b.uniqueId) || Infinity;
            if (taskA_es === taskB_es) return a.displayName.localeCompare(b.displayName);
            return taskA_es - taskB_es;
        });
    } else {
        allTasks.sort((a, b) => a.displayName.localeCompare(b.displayName));
    }

    const renderTaskRow = (task) => {
        const data = taskMap.get(task.uniqueId);
        if (!data) return;
        const predecessorsHtml = data.predecessors.length > 0 ? `<ul>${data.predecessors.map(p => `<li>${p}</li>`).join('')}</ul>` : '<em>None</em>';
        const successorsHtml = data.successors.length > 0 ? `<ul>${data.successors.map(s => `<li>${s}</li>`).join('')}</ul>` : '<em>None</em>';
        const row = sequencesOverviewTbody.insertRow();
        row.innerHTML = `
            <td>${predecessorsHtml}</td>
            <td><strong>${data.displayName}</strong></td>
            <td>${successorsHtml}</td>
            <td class="actions-cell">
                <button class="btn btn-warning edit-sequence-btn" data-id="${task.uniqueId}">Edit</button>
            </td>
        `;
    };

    const groupBy = document.getElementById('sequence-group').value;
    if (groupBy === 'category') {
        const groupedTasks = allTasks.reduce((acc, task) => {
            const category = task.category || (task.type === 'changeOrderItem' ? 'Change Orders' : 'Uncategorized');
            if (!acc[category]) acc[category] = [];
            acc[category].push(task);
            return acc;
        }, {});
        Object.keys(groupedTasks).sort().forEach(category => {
            const headerRow = sequencesOverviewTbody.insertRow();
            headerRow.className = 'category-header-row';
            headerRow.innerHTML = `<td colspan="4">${category}</td>`;
            groupedTasks[category].forEach(renderTaskRow);
        });
    } else {
        allTasks.forEach(renderTaskRow);
    }
};

const handleEditSequenceClick = async (taskUniqueId) => {
    currentSequenceTasks = await getAllProjectTasks(currentSequencingProjectId);
    const currentTask = currentSequenceTasks.find(t => t.uniqueId === taskUniqueId);
    if (!currentTask) return;

    sequenceModalTitle.textContent = `Edit Sequence for: ${currentTask.displayName}`;
    editingTaskIdInput.value = taskUniqueId;
    
    currentSequencePredecessors.clear();
    currentSequenceSuccessors.clear();

    // Robust ID handling
    let queryIds = [currentSequencingProjectId];
    if (typeof currentSequencingProjectId === 'string' && /^\d+$/.test(currentSequencingProjectId)) {
        queryIds.push(parseInt(currentSequencingProjectId));
    } else if (typeof currentSequencingProjectId === 'number') {
        queryIds.push(String(currentSequencingProjectId));
    }

    const existingPredecessorLinks = await db.tasks.where('projectId').anyOf(queryIds).and(link => link.successorId === taskUniqueId).toArray();
    existingPredecessorLinks.forEach(link => currentSequencePredecessors.set(link.predecessorId, { type: link.type || 'FS' }));

    const existingSuccessorLinks = await db.tasks.where('projectId').anyOf(queryIds).and(link => link.predecessorId === taskUniqueId).toArray();
    existingSuccessorLinks.forEach(link => currentSequenceSuccessors.set(link.successorId, { type: link.type || 'FS' }));

    sequenceSearchInput.value = '';
    renderSequenceTables();
    openSequenceEditModal();
};

const renderSequenceTables = () => {
    const editingTaskId = editingTaskIdInput.value;
    const filter = sequenceSearchInput.value.toLowerCase();

    sequenceAvailableTbody.innerHTML = '';
    
    const addAvailableRow = (id, name, allowPred, allowSucc) => {
        if (name.toLowerCase().includes(filter)) {
            const row = sequenceAvailableTbody.insertRow();
            let buttons = '';
            if (allowPred) buttons += `<button type="button" class="btn btn-sm btn-secondary add-pred-btn" data-id="${id}" style="margin-right:5px;">+ Pred</button>`;
            if (allowSucc) buttons += `<button type="button" class="btn btn-sm btn-secondary add-succ-btn" data-id="${id}">+ Succ</button>`;
            
            row.innerHTML = `<td>${name}</td><td style="text-align: center;">${buttons}</td>`;
        }
    };

    if (!currentSequencePredecessors.has('PROJECT_START')) {
        addAvailableRow('PROJECT_START', '-- Project Start --', true, false);
    }

    currentSequenceTasks.forEach(task => {
        if (task.uniqueId === editingTaskId) return;
        if (currentSequencePredecessors.has(task.uniqueId)) return;
        if (currentSequenceSuccessors.has(task.uniqueId)) return;
        addAvailableRow(task.uniqueId, task.displayName, true, true);
    });

    if (!currentSequenceSuccessors.has('PROJECT_END')) {
        addAvailableRow('PROJECT_END', '-- Project End --', false, true);
    }

    sequencePredecessorsTbody.innerHTML = '';
    const renderAssignedRow = (tbody, id, name, relType, link) => { // relType is 'pred' or 'succ'
        const row = tbody.insertRow();
        const linkType = link ? link.type : 'FS';
        row.innerHTML = `
            <td>${name}</td>
            <td>
                <select class="btn btn-sm btn-secondary dep-type-select" data-id="${id}" data-rel="${relType}">
                    <option value="FS" ${linkType === 'FS' ? 'selected' : ''}>Finish-Start</option>
                    <option value="SS" ${linkType === 'SS' ? 'selected' : ''}>Start-Start</option>
                    <option value="FF" ${linkType === 'FF' ? 'selected' : ''}>Finish-Finish</option>
                    <option value="SF" ${linkType === 'SF' ? 'selected' : ''}>Start-Finish</option>
                </select>
            </td>
            <td style="text-align: center;"><button type="button" class="btn btn-sm btn-danger remove-${relType}-btn" data-id="${id}">X</button></td>`;
    };

    if (currentSequencePredecessors.has('PROJECT_START')) {
        renderAssignedRow(sequencePredecessorsTbody, 'PROJECT_START', '-- Project Start --', 'pred', currentSequencePredecessors.get('PROJECT_START'));
    }
    currentSequenceTasks.forEach(task => {
        if (currentSequencePredecessors.has(task.uniqueId)) {
            renderAssignedRow(sequencePredecessorsTbody, task.uniqueId, task.displayName, 'pred', currentSequencePredecessors.get(task.uniqueId));
        }
    });

    sequenceSuccessorsTbody.innerHTML = '';
    currentSequenceTasks.forEach(task => {
        if (currentSequenceSuccessors.has(task.uniqueId)) {
            renderAssignedRow(sequenceSuccessorsTbody, task.uniqueId, task.displayName, 'succ', currentSequenceSuccessors.get(task.uniqueId));
        }
    });
    if (currentSequenceSuccessors.has('PROJECT_END')) {
        renderAssignedRow(sequenceSuccessorsTbody, 'PROJECT_END', '-- Project End --', 'succ', currentSequenceSuccessors.get('PROJECT_END'));
    }
};

const showSequencesForProject = async (projectId, projectName) => {
    currentSequencingProjectId = projectId;
    sequencingProjectName.textContent = projectName;
    document.getElementById('back-to-sequencing-projects').innerHTML = `&larr; Back to ${projectName}`;
    sequencingTasksView.classList.remove('hidden');
    await displaySequencesOverview();
};

function initializeSequencingModule() {
    sequencingProjectName = document.getElementById('sequencing-project-name');
    sequencesOverviewTbody = document.querySelector('#sequences-overview-tbody');
    unsequencedTasksList = document.getElementById('unsequenced-tasks-list');
    sequenceEditModal = document.getElementById('sequence-edit-modal');
    sequenceModalClose = document.querySelector('.sequence-modal-close');
    sequenceModalTitle = document.getElementById('sequence-modal-title');
    sequenceEditForm = document.getElementById('sequence-edit-form');
    editingTaskIdInput = document.getElementById('editingTaskId');
    sequenceAvailableTbody = document.getElementById('sequence-available-tasks-table').querySelector('tbody');
    sequencePredecessorsTbody = document.getElementById('sequence-predecessors-table').querySelector('tbody');
    sequenceSuccessorsTbody = document.getElementById('sequence-successors-table').querySelector('tbody');
    sequenceSearchInput = document.getElementById('sequence-search-task');

    sequencesOverviewTbody.addEventListener('click', (e) => {
        const button = e.target.closest('.edit-sequence-btn');
        if (button) {
            handleEditSequenceClick(button.dataset.id);
        }
    });

    unsequencedTasksList.addEventListener('click', (e) => {
        if (e.target.tagName === 'LI') {
            handleEditSequenceClick(e.target.dataset.id);
        }
    });

    // Add the missing event listeners for the dropdowns
    document.getElementById('sequence-sort').addEventListener('change', displaySequencesOverview);
    document.getElementById('sequence-group').addEventListener('change', displaySequencesOverview);
    document.getElementById('ai-sequence-btn').addEventListener('click', () => {
    runAiSequencing(currentSequencingProjectId);
});

    sequenceModalClose.addEventListener('click', closeSequenceEditModal);

    sequenceEditForm.addEventListener('click', (e) => {
        const target = e.target;
        if (target.classList.contains('add-pred-btn')) {
            currentSequencePredecessors.set(target.dataset.id, { type: 'FS' });
            renderSequenceTables();
        } else if (target.classList.contains('add-succ-btn')) {
            currentSequenceSuccessors.set(target.dataset.id, { type: 'FS' });
            renderSequenceTables();
        } else if (target.classList.contains('remove-pred-btn')) {
            currentSequencePredecessors.delete(target.dataset.id);
            renderSequenceTables();
        } else if (target.classList.contains('remove-succ-btn')) {
            currentSequenceSuccessors.delete(target.dataset.id);
            renderSequenceTables();
        }
    });

    sequenceEditForm.addEventListener('change', (e) => {
        const target = e.target;
        if (target.classList.contains('dep-type-select')) {
            const id = target.dataset.id;
            const relType = target.dataset.rel;
            const newType = target.value;
            if (relType === 'pred') {
                if (currentSequencePredecessors.has(id)) {
                    currentSequencePredecessors.get(id).type = newType;
                }
            } else if (relType === 'succ') {
                if (currentSequenceSuccessors.has(id)) {
                    currentSequenceSuccessors.get(id).type = newType;
                }
            }
        }
    });

    sequenceSearchInput.addEventListener('input', renderSequenceTables);

    sequenceEditForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        const currentTaskId = editingTaskIdInput.value;
        if (!currentTaskId) return;

        const newPredecessors = currentSequencePredecessors;
        const newSuccessors = currentSequenceSuccessors;

        // Robust ID handling
        let queryIds = [currentSequencingProjectId];
        if (typeof currentSequencingProjectId === 'string' && /^\d+$/.test(currentSequencingProjectId)) {
            queryIds.push(parseInt(currentSequencingProjectId));
        } else if (typeof currentSequencingProjectId === 'number') {
            queryIds.push(String(currentSequencingProjectId));
        }

        await db.transaction('rw', db.tasks, async () => {
            await db.tasks.where('projectId').anyOf(queryIds).and(link => link.successorId === currentTaskId).delete();
            await db.tasks.where('projectId').anyOf(queryIds).and(link => link.predecessorId === currentTaskId).delete();

            const linksToAdd = [];
            newPredecessors.forEach((link, id) => linksToAdd.push({ projectId: currentSequencingProjectId, predecessorId: id, successorId: currentTaskId, type: link.type || 'FS' }));
            newSuccessors.forEach((link, id) => linksToAdd.push({ projectId: currentSequencingProjectId, predecessorId: currentTaskId, successorId: id, type: link.type || 'FS' }));
            
            if (linksToAdd.length > 0) await db.tasks.bulkAdd(linksToAdd);
        });
        
        closeSequenceEditModal();
        await displaySequencesOverview();
    });
}