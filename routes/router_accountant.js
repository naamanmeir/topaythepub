'use strict';

const express = require('express');
const db = require('../module/database/db');
const data = require('../controllers/accounting/dataQueryController');
const maintenance = require('../controllers/accounting/maintenanceController');
const reports = require('../controllers/accounting/reportController');
const { reportAccess, createReportRouter } = require('./accountingReports');
const router = express.Router();

router.use(reportAccess);
// Resolve the store on first request, not during startup or unrelated unit tests.
let reportRouter;
router.use('/reports', (req, res, next) => {
    if (!reportRouter) reportRouter = createReportRouter(db.accounting);
    reportRouter(req, res, next);
});
router.get('/', (req, res) => Number(req.session.userclass) <= 50
    ? res.redirect('/manage#accounting') : res.render('accountant'));
router.post('/getAllData/:data', data.getDataByScope);
router.post('/requestReportArchive/:data', data.getArchiveReport);
router.get('/getListOfArchiveReport/', data.getArchiveList);
router.get('/createFileReportOrders/', reports.createOrdersReport);
router.get('/createFileReportClients/', reports.createClientsReport);
router.post('/backupTable/', maintenance.createBackup);
router.get('/resetClientsDataAfterRead/', maintenance.resetClientsData);
router.get('/removeOldBackups/', maintenance.removeOldBackups);

module.exports = router;
