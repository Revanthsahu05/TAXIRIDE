const rideservice = require('../services/ride-services')
const { validationResult } = require('express-validator')
const mapservice = require('../services/maps-services')
const { sendmessagetosocketid } = require('../socket')
const rideModel = require('../models/ride-model')
const Captain = require('../models/captain-model')
const captainModel = require('../models/captain-model')
module.exports.createride = async (req, res, next) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
        return res.status(404).json({ errors: errors.array() });
    }
    const { pickup, drop, vechiletype } = req.body
    try {
        const ride = await rideservice.createride({
            user: req.user._id,
            pickup: pickup,
            drop: drop,
            vechiletype: vechiletype
        })
        res.status(200).json(ride);
        const coordinates = await mapservice.getlocation(pickup)
        const captaininradius = await mapservice.getcaptaininradius(coordinates.lat, coordinates.lon, 100, vechiletype)
        // console.log(vechiletype)
        ride.otp = "";
        const rideuser = await rideModel.findById(ride._id).populate('user'); // for sending user data to socket
        captaininradius.forEach((captain) => {
            const captainId = captain._id || captain;
            sendmessagetosocketid(captainId, {
                event: 'new-ride',
                data: rideuser
            });
        });
    } catch (_error) {
        return res.status(404).json({ message: 'ride creation error' })
    }
}
module.exports.getfare = async (req, res, next) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
        return res.status(404).json({ errors: errors.array() });
    }
    const { pickup, drop } = req.query
    try {
        const fare = await rideservice.getfare(pickup, drop);
        return res.status(200).json(fare);
    } catch (_error) {
        return res.status(404).json({ message: 'fare calculation error' })
    }
}
module.exports.confirmride = async (req, res, next) => {
    const errors = validationResult(req)
    if (!errors.isEmpty()) {
        return res.status(400).json({ errors: errors.array() });
    }
    const { rideid } = req.body
    try {
        const ride = await rideservice.confirmride(rideid, req.captain._id);
        const userId = ride.user._id || ride.user;
        sendmessagetosocketid(userId, {
            event: "rideconfirmed",
            data: ride,
        });
        res.status(200).json(ride)
    } catch (error) {
        return res.status(500).json({ message: error.message })
    }
}
module.exports.startride = async (req, res, next) => {
    const errors = validationResult(req)
    if (!errors.isEmpty()) {
        return res.status(400).json({ errors: errors.array() });
    }
    const { rideid, otp } = req.query;
    try {
        const ride = await rideservice.startride(rideid, otp, req.captain._id)
        await Captain.findByIdAndUpdate(req.captain._id, { status: "inactive" });
        const userId = ride.user._id || ride.user;
        sendmessagetosocketid(userId, {
            event: 'ridestarted',
            data: ride
        });
        return res.status(200).json(ride)
    } catch (error) {
        return res.status(500).json({ message: error.message })
    }
}
module.exports.completeride = async (req, res, next) => {
    const errors = validationResult(req)
    if (!errors.isEmpty()) {
        return res.status(400).json({ errors: errors.array() })
    }
    const { rideid } = req.body;
    try {
        const ride = await rideservice.completeride(rideid, req.captain._id);
        if (!ride) return res.status(404).json({ message: "Ride not found" });

        // Update Captain Stats
        const fare = ride.fare;
        await Captain.findByIdAndUpdate(req.captain._id, {
            status: "active",
            $inc: {
                "earnings.total": fare,
                "earnings.monthly": fare,
                "earnings.today": fare,
                "rides.total": 1,
                "rides.monthly": 1,
                "rides.today": 1
            }
        });

        const userId = ride.user._id || ride.user;
        sendmessagetosocketid(userId, {
            event: "ridecompleted",
            data: ride,
        });
        return res.status(200).json(ride);
    } catch (error) {
        return res.status(500).json({ message: error.message });
    }
};

module.exports.cancelRide = async (req, res) => {
    const { rideid } = req.body;

    try {
        const ride = await rideModel.findByIdAndUpdate(rideid, { status: "cancelled" }, { new: true }).populate("captain").populate('user');
        if (!ride) return res.status(404).json({ message: "Ride not found" });

        if (ride.captain) {
            await captainModel.findByIdAndUpdate(ride.captain._id, { status: "active" });
            const captainId = ride.captain._id || ride.captain;
            sendmessagetosocketid(captainId, {
                event: "ridecancelled",
                data: ride,
            });
        }

        if (ride.user) {
            const userId = ride.user._id || ride.user;
            sendmessagetosocketid(userId, {
                event: "ridecancelled",
                data: ride,
            });
        }

        return res.status(200).json({ message: "Ride cancelled successfully" });
    } catch (error) {
        return res.status(500).json({ message: error.message });
    }
};
module.exports.updatecancel = async (req, res) => {
    const errors = validationResult(req)
    if (!errors.isEmpty()) {
        return res.status(400).json({ errors: errors.array() })
    }
    const rideid = req.body.rideid
    await rideModel.findByIdAndUpdate(rideid, {
        status: 'cancelled'
    })
}


module.exports.rateCaptain = async (req, res) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
        return res.status(400).json({ errors: errors.array() });
    }
    const { rideid, rating } = req.body;
    try {
        const ride = await rideModel.findById(rideid).populate('captain');
        if (!ride) return res.status(404).json({ message: 'Ride not found' });

        const captain = ride.captain;
        const currentRating = captain.ratings.average || 0;
        const currentCount = captain.ratings.count || 0;

        const newCount = currentCount + 1;
        const newRating = ((currentRating * currentCount) + rating) / newCount;

        await Captain.findByIdAndUpdate(captain._id, {
            "ratings.average": parseFloat(newRating.toFixed(1)),
            "ratings.count": newCount
        });

        return res.status(200).json({ message: 'Rating submitted successfully' });
    } catch (error) {
        return res.status(500).json({ message: error.message });
    }
};

module.exports.getActiveRideUser = async (req, res) => {
    try {
        const activeRide = await rideModel.findOne({
            user: req.user._id,
            status: { $in: ['pending', 'accepted', 'ongoing'] }
        }).populate('captain').populate('user').select('+otp');

        return res.status(200).json(activeRide || null);
    } catch (error) {
        return res.status(500).json({ message: error.message });
    }
};

module.exports.getActiveRideCaptain = async (req, res) => {
    try {
        const activeRide = await rideModel.findOne({
            captain: req.captain._id,
            status: { $in: ['accepted', 'ongoing'] }
        }).populate('user').populate('captain');

        return res.status(200).json(activeRide || null);
    } catch (error) {
        return res.status(500).json({ message: error.message });
    }
};
